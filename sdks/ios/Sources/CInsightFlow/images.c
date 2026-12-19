#include "images.h"
#include "CInsightFlow.h"

#include <dlfcn.h>
#include <mach-o/dyld.h>
#include <mach-o/getsect.h>
#include <mach-o/loader.h>
#include <mach/mach.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  uintptr_t start, end;
  const char *name; // last part of the path, owned by dyld
  uint8_t uuid[16];
} image_t;

typedef struct {
  int count;
  image_t images[];
} table_t;

// A handler may be reading the table while a new one is put in place, so the previous one is freed one round later.
static _Atomic(table_t *) table;
static table_t *retired;
static uint32_t noted;
static atomic_flag noting = ATOMIC_FLAG_INIT;

// Libraries that explain a crash in the section Apple's crash logs quote from, most telling first.
static const char *const speakers[] = {"libswiftCore.dylib", "libc++abi.dylib", "libsystem_malloc.dylib", "libdispatch.dylib"};
enum { SPEAKERS = sizeof speakers / sizeof *speakers };
typedef struct {
  uint64_t version, message, signature, backtrace, message2;
} words_t;
static _Atomic(const words_t *) words[SPEAKERS];

static const char *last_part(const char *path) {
  const char *slash = strrchr(path, '/');
  return slash ? slash + 1 : path;
}

static int speaker(const char *name) {
  for (int i = 0; i < SPEAKERS; i++) {
    if (strcmp(name, speakers[i]) == 0) return i;
  }
  return -1;
}

static void note_words(const struct mach_header_64 *header, const char *name) {
  int i = speaker(name);
  if (i < 0) return;
  unsigned long size = 0;
  const void *section = getsectiondata(header, "__DATA", "__crash_info", &size);
  if (!section) section = getsectiondata(header, "__DATA_DIRTY", "__crash_info", &size);
  if (section && size >= sizeof(words_t)) atomic_store(&words[i], (const words_t *)section);
}

static bool read_image(const struct mach_header_64 *header, const char *path, image_t *image) {
  if (!header || header->magic != MH_MAGIC_64) return false;
  image->start = (uintptr_t)header;
  image->name = last_part(path);
  uintptr_t cursor = (uintptr_t)(header + 1);
  for (uint32_t i = 0; i < header->ncmds; i++) {
    const struct load_command *command = (const struct load_command *)cursor;
    if (command->cmd == LC_SEGMENT_64) {
      const struct segment_command_64 *segment = (const struct segment_command_64 *)command;
      if (strcmp(segment->segname, SEG_TEXT) == 0) image->end = image->start + (uintptr_t)segment->vmsize;
    } else if (command->cmd == LC_UUID) {
      memcpy(image->uuid, ((const struct uuid_command *)command)->uuid, sizeof image->uuid);
    }
    cursor += command->cmdsize;
  }
  note_words(header, image->name);
  return image->end > image->start;
}

// What a report on a crash in the first moments cannot do without: the code of the app, which is the first image and
// whatever else is in its bundle, and the libraries that say why a process died. Their names are quickly gone through.
static bool is_needed_first(uint32_t index, const char *path) {
  return index == 0 || strstr(path, ".app/") != NULL || speaker(last_part(path)) >= 0;
}

static void note_images(bool only_first) {
  uint32_t total = _dyld_image_count();
  if (only_first ? atomic_load(&table) != NULL : total <= noted) return;
  table_t *next = calloc(1, sizeof(table_t) + total * sizeof(image_t));
  if (!next) return;
  for (uint32_t i = 0; i < total; i++) {
    const char *path = _dyld_get_image_name(i);
    if (!path || (only_first && !is_needed_first(i, path))) continue;
    if (read_image((const struct mach_header_64 *)_dyld_get_image_header(i), path, &next->images[next->count])) next->count++;
  }
  if (!only_first) noted = total;
  table_t *previous = atomic_exchange(&table, next);
  free(retired);
  retired = previous;
}

void if_crash_note_images(bool only_first) {
  // Whoever comes second can do without.
  if (atomic_flag_test_and_set(&noting)) return;
  note_images(only_first);
  atomic_flag_clear(&noting);
}

static void put_uuid(const uint8_t *uuid, char *out) {
  static const char digits[] = "0123456789ABCDEF";
  for (int i = 0; i < 16; i++) {
    if (i == 4 || i == 6 || i == 8 || i == 10) *out++ = '-';
    *out++ = digits[uuid[i] >> 4];
    *out++ = digits[uuid[i] & 15];
  }
  *out = 0;
}

static size_t put(const char *text, char *out, size_t size, size_t at) {
  while (*text && at + 1 < size) out[at++] = *text++;
  out[at] = 0;
  return at;
}

static size_t put_hex(uintptr_t value, char *out, size_t size, size_t at) {
  char text[19];
  int i = sizeof text - 1;
  text[i] = 0;
  do text[--i] = "0123456789abcdef"[value & 15];
  while (value >>= 4);
  text[--i] = 'x';
  text[--i] = '0';
  return put(text + i, out, size, at);
}

size_t if_put_address(uintptr_t address, char *out, size_t size) {
  const table_t *known = atomic_load(&table);
  for (int i = 0; known && i < known->count; i++) {
    const image_t *image = &known->images[i];
    if (address < image->start || address >= image->end) continue;
    char uuid[37];
    put_uuid(image->uuid, uuid);
    size_t at = put(uuid, out, size, 0);
    at = put(" ", out, size, at);
    at = put_hex(address - image->start, out, size, at);
    at = put(" ", out, size, at);
    return put(image->name, out, size, at);
  }
  return put_hex(address, out, size, put("- ", out, size, 0));
}

bool if_describe_address(uintptr_t address, char *out, int size) {
  return size > 0 && if_put_address(address, out, (size_t)size) > 0 && out[0] != '-';
}

bool if_symbol(const char *image, const char *uuid, uintptr_t offset, char *out, int size, uintptr_t *delta) {
  const table_t *known = atomic_load(&table);
  for (int i = 0; known && i < known->count; i++) {
    const image_t *candidate = &known->images[i];
    char text[37];
    if (strcmp(candidate->name, image) != 0) continue;
    put_uuid(candidate->uuid, text);
    if (strcmp(text, uuid) != 0) continue;
    Dl_info info;
    uintptr_t address = candidate->start + offset;
    if (!dladdr((const void *)address, &info) || !info.dli_sname || !info.dli_saddr) return false;
    strlcpy(out, info.dli_sname, (size_t)size);
    *delta = address - (uintptr_t)info.dli_saddr;
    return true;
  }
  return false;
}

bool if_copy_memory(uintptr_t from, void *to, size_t size) {
  vm_size_t copied = 0;
  return vm_read_overwrite(mach_task_self(), from, size, (vm_address_t)to, &copied) == KERN_SUCCESS && copied == size;
}

static bool copy_text(uint64_t from, char *out, size_t size) {
  size_t at = 0;
  while (from && at + 1 < size) {
    // One page at a time: the text may end right before memory that is not mapped.
    size_t chunk = 4096 - (size_t)((from + at) & 4095);
    if (chunk > size - 1 - at) chunk = size - 1 - at;
    if (!if_copy_memory((uintptr_t)from + at, out + at, chunk)) break;
    for (size_t i = 0; i < chunk; i++) {
      if (out[at + i] == 0) return at + i > 0;
    }
    at += chunk;
  }
  out[at] = 0;
  return at > 0;
}

bool if_last_words(char *out, size_t size) {
  for (int i = 0; i < SPEAKERS; i++) {
    const words_t *section = atomic_load(&words[i]);
    if (!section) continue;
    if (copy_text(section->message, out, size) || copy_text(section->message2, out, size)) return true;
  }
  return false;
}
