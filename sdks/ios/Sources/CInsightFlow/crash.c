// Reports why the process died. Everything reachable from on_signal() is async-signal-safe: no allocation, no locks, no
// Objective-C or Swift. The next launch reads the report and turns it into an event.
#include "CInsightFlow.h"
#include "images.h"

#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/ucontext.h>
#include <time.h>
#include <unistd.h>

static const int signals[] = {SIGABRT, SIGBUS, SIGFPE, SIGILL, SIGSEGV, SIGSYS, SIGTRAP};
enum { SIGNALS = sizeof signals / sizeof *signals, MAX_FRAMES = 64, SPARE_STACK = 64 * 1024 };

static struct sigaction before[SIGNALS];
static bool installed;
static char report_path[1024], consent_path[1024];
static uint64_t launched;
static bool in_background, consent_needed;
static atomic_bool active, consent_unread, written, finished;
static atomic_flag entered = ATOMIC_FLAG_INIT;

static char report[16 * 1024];
static size_t length;

static void put(const char *text) {
  while (*text && length + 1 < sizeof report) {
    char c = *text++;
    report[length++] = c == '\n' || c == '\r' ? ' ' : c; // one fact per line
  }
}

static void end_line(void) { report[length < sizeof report ? length++ : length - 1] = '\n'; }

static void put_number(uint64_t value) {
  char text[21];
  int i = sizeof text - 1;
  text[i] = 0;
  do text[--i] = (char)('0' + value % 10);
  while (value /= 10);
  put(text + i);
}

static void put_process(void) {
  struct timespec now;
  clock_gettime(CLOCK_REALTIME, &now);
  put("time ");
  put_number((uint64_t)now.tv_sec * 1000 + (uint64_t)now.tv_nsec / 1000000);
  end_line();
  put("launch ");
  put_number(launched);
  end_line();
  if (in_background) {
    put("background yes");
    end_line();
  }
}

static void put_frames(const uintptr_t *frames, int count) {
  char line[256];
  for (int i = 0; i < count; i++) {
    if_put_address(frames[i], line, sizeof line);
    put("frame ");
    put(line);
    end_line();
  }
}

static bool may_keep_report(void) {
  if (!atomic_load(&consent_unread)) return true;
  int file = open(consent_path, O_RDONLY);
  if (file < 0) return errno == ENOENT && !consent_needed;
  char answer[64];
  ssize_t size = read(file, answer, sizeof answer - 1);
  close(file);
  answer[size > 0 ? size : 0] = 0;
  return strstr(answer, "true") != NULL;
}

static int open_report(void) { return open(report_path, O_WRONLY | O_CREAT | O_TRUNC, 0600); }

// An app can crash before the SDK has ever stored anything.
static void make_folders(void) {
  for (char *slash = strchr(report_path + 1, '/'); slash; slash = strchr(slash + 1, '/')) {
    *slash = 0;
    mkdir(report_path, 0700);
    *slash = '/';
  }
}

static void save(void) {
  int file = open_report();
  if (file < 0 && errno == ENOENT) {
    make_folders();
    file = open_report();
  }
  if (file < 0) return;
  for (size_t done = 0; done < length;) {
    ssize_t n = write(file, report + done, length - done);
    if (n <= 0) break;
    done += (size_t)n;
  }
  close(file);
  atomic_store(&written, true);
}

// Follows the chain of frame pointers from the place of the crash to main().
static int walk(const ucontext_t *context, uintptr_t *frames) {
  const uintptr_t address_bits = 0x00007fffffffffff; // the rest are signatures and flags
  int count = 0;
#if defined(__arm64__)
  uintptr_t fp = (uintptr_t)__darwin_arm_thread_state64_get_fp(context->uc_mcontext->__ss);
  uintptr_t caller = (uintptr_t)__darwin_arm_thread_state64_get_lr(context->uc_mcontext->__ss) & address_bits;
  frames[count++] = (uintptr_t)__darwin_arm_thread_state64_get_pc(context->uc_mcontext->__ss) & address_bits;
  if (caller) frames[count++] = caller - 1;
#elif defined(__x86_64__)
  uintptr_t fp = (uintptr_t)context->uc_mcontext->__ss.__rbp;
  frames[count++] = (uintptr_t)context->uc_mcontext->__ss.__rip;
#else
#error "Unknown processor"
#endif
  struct {
    uintptr_t next, caller;
  } link;
  while (count < MAX_FRAMES && fp && (fp & 7) == 0 && if_copy_memory(fp, &link, sizeof link)) {
    link.next &= address_bits;
    link.caller &= address_bits;
    if (!link.caller) break;
    // A call that never returns can be the last instruction of its function: look just before the return address.
    if (count < 2 || frames[count - 1] != link.caller - 1) frames[count++] = link.caller - 1;
    if (link.next <= fp) break; // callers live at higher addresses
    fp = link.next;
  }
  return count;
}

static void report_signal(int number, const siginfo_t *info, const ucontext_t *context) {
  static uintptr_t frames[MAX_FRAMES];
  static char text[1024];
  length = 0;
  put("signal ");
  put_number((uint64_t)number);
  end_line();
  put_process();
  if (info && (number == SIGSEGV || number == SIGBUS)) {
    put("address ");
    put_number((uint64_t)(uintptr_t)info->si_addr);
    end_line();
  }
  if (if_last_words(text, sizeof text)) {
    put("reason ");
    put(text);
    end_line();
  }
  if (context && context->uc_mcontext) put_frames(frames, walk(context, frames));
  save();
}

static void hand_over(void) {
  for (int i = 0; i < SIGNALS; i++) sigaction(signals[i], &before[i], NULL);
}

static void on_signal(int number, siginfo_t *info, void *context) {
  int saved = errno;
  if (atomic_flag_test_and_set(&entered)) {
    // Another thread is dying at the same time: let its report reach the disk first.
    const struct timespec moment = {0, 50 * 1000 * 1000};
    for (int i = 0; i < 20 && !atomic_load(&finished); i++) nanosleep(&moment, NULL);
  } else {
    if (atomic_load(&active) && !atomic_load(&written) && may_keep_report()) {
      report_signal(number, info, (const ucontext_t *)context);
    }
    atomic_store(&finished, true);
  }
  hand_over();
  errno = saved;
  // A faulting instruction runs again when this returns and then meets the previous handler with the original details.
  // A signal that some process sent (abort, kill) is not repeated, so it has to be sent again.
  if (info && info->si_pid != 0) raise(number);
}

void if_crash_install(const char *path, uint64_t launch, const char *consent, bool is_needed) {
  strlcpy(report_path, path, sizeof report_path);
  launched = launch;
  in_background = if_process_in_background();
  if (consent) strlcpy(consent_path, consent, sizeof consent_path);
  consent_needed = is_needed;
  atomic_store(&consent_unread, consent != NULL);
  atomic_store(&active, true);
  if (installed) return;
  installed = true;
  struct sigaction action;
  memset(&action, 0, sizeof action);
  action.sa_sigaction = on_signal;
  action.sa_flags = SA_SIGINFO | SA_ONSTACK;
  sigemptyset(&action.sa_mask);
  for (int i = 0; i < SIGNALS; i++) sigaction(signals[i], &action, &before[i]);
}

void if_crash_uninstall(void) {
  atomic_store(&active, false);
  if (!installed) return;
  for (int i = 0; i < SIGNALS; i++) {
    struct sigaction now;
    // Someone who installed a handler after us calls ours: it must stay, and passes the signal on.
    if (sigaction(signals[i], NULL, &now) != 0 || now.sa_sigaction != on_signal) return;
  }
  hand_over();
  installed = false;
}

void if_crash_protect_thread(void) {
  stack_t current;
  if (sigaltstack(NULL, &current) != 0 || !(current.ss_flags & SS_DISABLE)) return;
  stack_t spare;
  memset(&spare, 0, sizeof spare);
  spare.ss_size = SPARE_STACK;
  spare.ss_sp = malloc(spare.ss_size);
  if (spare.ss_sp && sigaltstack(&spare, NULL) != 0) free(spare.ss_sp);
}

void if_crash_write_exception(const char *name, const char *reason, const uintptr_t *addresses, int count) {
  if (!atomic_load(&active) || !may_keep_report() || atomic_flag_test_and_set(&entered)) return;
  length = 0;
  put("exception ");
  put(name);
  end_line();
  put("reason ");
  put(reason);
  end_line();
  put_process();
  static uintptr_t frames[MAX_FRAMES];
  int kept = count < MAX_FRAMES ? count : MAX_FRAMES;
  for (int i = 0; i < kept; i++) frames[i] = addresses[i] ? addresses[i] - 1 : 0;
  put_frames(frames, kept);
  save();
  atomic_store(&finished, true);
}
