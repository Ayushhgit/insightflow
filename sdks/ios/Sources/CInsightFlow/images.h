// The libraries loaded in this process, readable from a signal handler.
#ifndef INSIGHTFLOW_IMAGES_H
#define INSIGHTFLOW_IMAGES_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Appends "uuid offset name" of the image that holds `address`, or the bare address. Async-signal-safe.
size_t if_put_address(uintptr_t address, char *out, size_t size);

// The last words a system library left for the crash log, such as Swift's "Fatal error: Index out of range".
// Async-signal-safe.
bool if_last_words(char *out, size_t size);

// Copies memory that may not be mapped. Async-signal-safe.
bool if_copy_memory(uintptr_t from, void *to, size_t size);

#endif
