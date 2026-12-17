#include "probe.h"
#include <fcntl.h>
#include <mach-o/dyld.h>
#include <mach-o/getsect.h>
#include <mach-o/loader.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/sysctl.h>
#include <sys/ucontext.h>
#include <unistd.h>

typedef struct { uint64_t version, message, signature, backtrace, message2, thread, dialog_mode, abort_cause; } crash_info_t;
static const crash_info_t *infos[2048];
static const char *names[2048];
static int info_count;
static char target[1024];

static void put(int fd, const char *s) { write(fd, s, strlen(s)); }

static void handler(int sig, siginfo_t *info, void *uap) {
  int fd = open(target, O_WRONLY | O_CREAT | O_APPEND, 0644);
  char line[2048];
  ucontext_t *u = uap;
#if defined(__arm64__)
  unsigned long pc = (unsigned long)__darwin_arm_thread_state64_get_pc(u->uc_mcontext->__ss);
#else
  unsigned long pc = u->uc_mcontext->__ss.__rip;
#endif
  snprintf(line, sizeof line, "PROBE signal=%d code=%d addr=%p pc=%lx pid=%d\n", sig, info->si_code, info->si_addr, pc, info->si_pid);
  put(fd, line);
  for (int i = 0; i < info_count; i++) {
    if (infos[i]->message || infos[i]->message2) {
      snprintf(line, sizeof line, "PROBE crash_info %s v%llu message=%s message2=%s\n", names[i], infos[i]->version,
               infos[i]->message ? (const char *)infos[i]->message : "-", infos[i]->message2 ? (const char *)infos[i]->message2 : "-");
      put(fd, line);
    }
  }
  close(fd);
  signal(sig, SIG_DFL);
}

void probe_crash_install(const char *path) {
  strlcpy(target, path, sizeof target);
  for (uint32_t i = 0; i < _dyld_image_count() && info_count < 2048; i++) {
    const char *segs[] = {"__DATA", "__DATA_DIRTY", "__AUTH"};
    for (int s = 0; s < 3; s++) {
      unsigned long size = 0;
      uint8_t *p = getsectiondata((const struct mach_header_64 *)_dyld_get_image_header(i), segs[s], "__crash_info", &size);
      if (p && size >= 48) {
        const char *n = strrchr(_dyld_get_image_name(i), '/');
        names[info_count] = n ? n + 1 : "?";
        infos[info_count++] = (const crash_info_t *)p;
        printf("PROBE crash_info section in %s %s size=%lu\n", n ? n + 1 : "?", segs[s], size);
      }
    }
  }
  int sigs[] = {SIGABRT, SIGILL, SIGTRAP, SIGSEGV, SIGBUS, SIGFPE, SIGSYS};
  for (int i = 0; i < 7; i++) {
    struct sigaction sa = {0}, old;
    sa.sa_sigaction = handler;
    sa.sa_flags = SA_SIGINFO | SA_ONSTACK;
    sigaction(sigs[i], &sa, &old);
    printf("PROBE previous handler for %d: %p flags=%x\n", sigs[i], (void *)old.sa_sigaction, old.sa_flags);
  }
}

double probe_process_start(void) {
  struct kinfo_proc p;
  size_t len = sizeof p;
  int mib[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()};
  if (sysctl(mib, 4, &p, &len, NULL, 0) != 0) return 0;
  return (double)p.kp_proc.p_starttime.tv_sec + p.kp_proc.p_starttime.tv_usec / 1e6;
}
__attribute__((constructor)) static void at_load(void) {
  const char *v = getenv("ActivePrewarm");
  printf("PROBE load ActivePrewarm=%s\n", v ? v : "nil");
}
