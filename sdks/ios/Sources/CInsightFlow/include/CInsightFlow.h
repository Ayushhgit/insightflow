// The parts of InsightFlow that must be C: what happens inside a crashing process, and facts about its launch.
#ifndef CINSIGHTFLOW_H
#define CINSIGHTFLOW_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// When the kernel started this process, in seconds since 1970; 0 when unknown.
double if_process_start(void);

// True when iOS started the process ahead of time ("prewarming"): its age then says nothing about launch time.
bool if_process_prewarmed(void);

// True when iOS started the process for some work in the background, such as a silent push: nobody is looking at the app.
bool if_process_in_background(void);

// Writes a report to `path` when the process dies of a signal, then hands over to the handler that was there before.
// `launch` (in ms since 1970) tells the next process which one it was.
//
// `consent` is the file with the person's answer to the consent question, as long as nobody has read it: a dying process
// then does so itself. Without a "yes" in it nothing is written, nor without the file when consent `is_needed`. NULL when
// it is known that reports may be kept.
void if_crash_install(const char *path, uint64_t launch, const char *consent, bool is_needed);

// Stops writing reports. Handlers installed by others stay in place.
void if_crash_uninstall(void);

// Gives the calling thread a spare stack, so that running out of stack space can be reported too.
void if_crash_protect_thread(void);

// Notes which libraries are loaded, so that a report can name them. With `only_first` that is the app itself and the few
// that say why a process died, which takes no time to speak of. Cheap when nothing new was loaded.
void if_crash_note_images(bool only_first);

// Writes the report of an uncaught Objective-C exception. The abort() that follows does not replace it.
void if_crash_write_exception(const char *name, const char *reason, const uintptr_t *addresses, int count);

// Writes "image offset uuid" of an address in this process to `out`; false when it belongs to no known image.
bool if_describe_address(uintptr_t address, char *out, int size);

// Finds the symbol at `offset` in a loaded image with this name and UUID; `delta` is the distance from its start.
bool if_symbol(const char *image, const char *uuid, uintptr_t offset, char *out, int size, uintptr_t *delta);

#ifdef __cplusplus
}
#endif

#endif
