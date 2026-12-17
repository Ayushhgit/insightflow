#include "CInsightFlow.h"

#include <mach/mach.h>
#include <mach/task_policy.h>
#include <stdlib.h>
#include <sys/sysctl.h>
#include <unistd.h>

static bool prewarmed;

// UIKit removes the variable before the app delegate runs, so it has to be read while the process loads.
__attribute__((constructor)) static void note_prewarming(void) {
  const char *value = getenv("ActivePrewarm");
  prewarmed = value != NULL && value[0] == '1';
}

bool if_process_prewarmed(void) { return prewarmed; }

// The state of UIApplication does not tell: in an app with scenes it is "background" until the first scene is there.
bool if_process_in_background(void) {
  task_category_policy_data_t policy;
  mach_msg_type_number_t count = TASK_CATEGORY_POLICY_COUNT;
  boolean_t is_default = false;
  kern_return_t result = task_policy_get(mach_task_self(), TASK_CATEGORY_POLICY, (task_policy_t)&policy, &count, &is_default);
  return result == KERN_SUCCESS && !is_default && (policy.role == TASK_NONUI_APPLICATION || policy.role == TASK_DARWINBG_APPLICATION);
}

double if_process_start(void) {
  struct kinfo_proc process;
  size_t size = sizeof process;
  int query[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()};
  if (sysctl(query, 4, &process, &size, NULL, 0) != 0 || size == 0) return 0;
  struct timeval started = process.kp_proc.p_starttime;
  return (double)started.tv_sec + (double)started.tv_usec / 1e6;
}
