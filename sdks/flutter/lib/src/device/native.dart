/// Two things Dart has no API for, asked from the operating system's C library: the name of the time zone and when the
/// process started. Whatever goes wrong here, the answer is null.
library;

import 'dart:convert';
import 'dart:ffi';
import 'dart:io';

final DynamicLibrary _process = DynamicLibrary.process();

String? nativeTimeZone() {
  try {
    if (Platform.isAndroid) return _androidTimeZone();
    if (Platform.isIOS || Platform.isMacOS) return _appleTimeZone();
    if (Platform.isLinux) return _linuxTimeZone();
    if (Platform.isWindows) return _windowsTimeZone();
  } catch (_) {
    // A symbol is missing on this version of the system.
  }
  return null;
}

/// Milliseconds since the epoch.
int? nativeProcessStart() {
  try {
    if (Platform.isAndroid || Platform.isLinux) return _linuxProcessStart();
    if (Platform.isIOS || Platform.isMacOS) return _appleProcessStart();
    if (Platform.isWindows) return _windowsProcessStart();
  } catch (_) {
    // As above.
  }
  return null;
}

/// Runs [use] with [size] zeroed bytes outside Dart's heap.
T _withMemory<T>(int size, T Function(Pointer<Uint8> memory) use) {
  final library = Platform.isWindows ? DynamicLibrary.open('ucrtbase.dll') : _process;
  final allocate =
      library.lookupFunction<Pointer<Uint8> Function(Size, Size), Pointer<Uint8> Function(int, int)>('calloc');
  final free = library.lookupFunction<Void Function(Pointer<Uint8>), void Function(Pointer<Uint8>)>('free');
  final memory = allocate(size, 1);
  if (memory == nullptr) throw const OutOfMemoryError();
  try {
    return use(memory);
  } finally {
    free(memory);
  }
}

String _readText(Pointer<Uint8> memory, int size) =>
    utf8.decode(memory.asTypedList(size).takeWhile((byte) => byte != 0).toList());

void _writeText(Pointer<Uint8> memory, String text) => memory.asTypedList(text.length).setAll(0, ascii.encode(text));

// ------------------------------------------------------------------ time zone

String? _androidTimeZone() {
  final read = _process.lookupFunction<Int Function(Pointer<Uint8>, Pointer<Uint8>),
      int Function(Pointer<Uint8>, Pointer<Uint8>)>('__system_property_get');
  const name = 'persist.sys.timezone';
  return _withMemory(256, (memory) {
    _writeText(memory, name);
    final value = memory + 64;
    return read(memory, value) > 0 ? _readText(value, 92) : null;
  });
}

String? _appleTimeZone() {
  final current = _process.lookupFunction<Pointer<Void> Function(), Pointer<Void> Function()>('CFTimeZoneCopySystem');
  final name = _process.lookupFunction<Pointer<Void> Function(Pointer<Void>), Pointer<Void> Function(Pointer<Void>)>(
      'CFTimeZoneGetName');
  final copy = _process.lookupFunction<Uint8 Function(Pointer<Void>, Pointer<Uint8>, Long, Uint32),
      int Function(Pointer<Void>, Pointer<Uint8>, int, int)>('CFStringGetCString');
  final release = _process.lookupFunction<Void Function(Pointer<Void>), void Function(Pointer<Void>)>('CFRelease');
  const utf8Encoding = 0x08000100;
  final zone = current();
  try {
    return _withMemory(
        128, (memory) => copy(name(zone), memory, 128, utf8Encoding) != 0 ? _readText(memory, 128) : null);
  } finally {
    release(zone);
  }
}

String? _linuxTimeZone() {
  final set = Platform.environment['TZ'];
  if (set != null && set.contains('/')) return set.replaceFirst(':', '');
  final path = File('/etc/localtime').resolveSymbolicLinksSync();
  const folder = '/zoneinfo/';
  final at = path.indexOf(folder);
  return at < 0 ? null : path.substring(at + folder.length);
}

/// Through ICU, which is part of Windows 10 and later; Windows' own names are not IANA names.
String? _windowsTimeZone() {
  final read = DynamicLibrary.open('icu.dll').lookupFunction<Int32 Function(Pointer<Uint16>, Int32, Pointer<Int32>),
      int Function(Pointer<Uint16>, int, Pointer<Int32>)>('ucal_getDefaultTimeZone');
  return _withMemory(264, (memory) {
    final text = (memory + 8).cast<Uint16>();
    final length = read(text, 128, memory.cast());
    return length > 0 && length < 128 ? String.fromCharCodes(text.asTypedList(length)) : null;
  });
}

// ------------------------------------------------------------------ process start

/// /proc gives the start in hundredths of a second since the device booted.
int _linuxProcessStart() {
  final stat = File('/proc/self/stat').readAsStringSync();
  // The second field is the program's name in brackets and may contain spaces. Field 22 is the start time.
  final afterName = stat.substring(stat.lastIndexOf(')') + 2).split(' ');
  final started = int.parse(afterName[19]) * 10;
  final clock =
      _process.lookupFunction<Int Function(Int, Pointer<Long>), int Function(int, Pointer<Long>)>('clock_gettime');
  const sinceBoot = 7; // CLOCK_BOOTTIME, which goes on while the device sleeps
  return _withMemory(16, (memory) {
    final time = memory.cast<Long>();
    if (clock(sinceBoot, time) != 0) throw const OSError();
    final uptime = time[0] * 1000 + time[1] ~/ 1000000;
    return DateTime.now().millisecondsSinceEpoch - (uptime - started);
  });
}

int _appleProcessStart() {
  final sysctl = _process.lookupFunction<
      Int Function(Pointer<Int>, UnsignedInt, Pointer<Uint8>, Pointer<Size>, Pointer<Void>, Size),
      int Function(Pointer<Int>, int, Pointer<Uint8>, Pointer<Size>, Pointer<Void>, int)>('sysctl');
  const infoSize = 1024; // struct kinfo_proc has 648 bytes
  return _withMemory(32 + infoSize, (memory) {
    final query = memory.cast<Int>();
    query[0] = 1; // CTL_KERN
    query[1] = 14; // KERN_PROC
    query[2] = 1; // KERN_PROC_PID
    query[3] = pid;
    final length = (memory + 16).cast<Size>()..value = infoSize;
    final info = memory + 32;
    if (sysctl(query, 4, info, length, nullptr, 0) != 0) throw const OSError();
    // It begins with the start time: seconds as a long, then microseconds as an int.
    return info.cast<Long>().value * 1000 + (info + 8).cast<Int32>().value ~/ 1000;
  });
}

/// Windows counts in tenths of a microsecond since 1601.
int _windowsProcessStart() {
  final kernel = DynamicLibrary.open('kernel32.dll');
  final current = kernel.lookupFunction<IntPtr Function(), int Function()>('GetCurrentProcess');
  final read = kernel.lookupFunction<
      Int32 Function(IntPtr, Pointer<Uint64>, Pointer<Uint64>, Pointer<Uint64>, Pointer<Uint64>),
      int Function(int, Pointer<Uint64>, Pointer<Uint64>, Pointer<Uint64>, Pointer<Uint64>)>('GetProcessTimes');
  const epoch = 116444736000000000;
  return _withMemory(32, (memory) {
    final times = memory.cast<Uint64>();
    if (read(current(), times, times + 1, times + 2, times + 3) == 0) throw const OSError();
    return (times.value - epoch) ~/ 10000;
  });
}
