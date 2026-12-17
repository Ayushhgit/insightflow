import 'dart:math';
import 'dart:typed_data';

/// A small JPEG encoder (baseline, 4:2:0). The engine only writes PNG, which is several times larger for screens with
/// photos on them.
Uint8List encodeJpeg(Uint8List rgba, int width, int height, {int quality = 50}) =>
    _Encoder(rgba, width, height, quality).encode();

/// Order in which the 64 values of a block are stored.
const List<int> _zigZag = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, //
  28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54,
  47, 55, 62, 63,
];

/// Quantisation tables of the JPEG standard (annex K), row by row.
const List<int> _luminance = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, //
  87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];
const List<int> _chrominance = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, //
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99,
];

/// Huffman tables of the standard: how many codes there are of each length from 1 to 16, then the values in order.
const List<int> _dcLuminanceLengths = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const List<int> _dcChrominanceLengths = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const List<int> _dcValues = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const List<int> _acLuminanceLengths = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const List<int> _acLuminanceValues = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, //
  0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09,
  0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a,
  0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65,
  0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88,
  0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9,
  0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca,
  0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea,
  0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
];
const List<int> _acChrominanceLengths = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const List<int> _acChrominanceValues = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, //
  0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16,
  0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39,
  0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64,
  0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86,
  0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8,
  0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9,
  0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa,
];

/// Code and length for every value of a Huffman table.
class _Codes {
  _Codes(List<int> lengths, List<int> values) {
    var code = 0;
    var next = 0;
    for (var bits = 1; bits <= 16; bits++) {
      for (var i = 0; i < lengths[bits - 1]; i++) {
        final value = values[next++];
        codes[value] = code++;
        sizes[value] = bits;
      }
      code <<= 1;
    }
  }

  final Uint16List codes = Uint16List(256);
  final Uint8List sizes = Uint8List(256);
}

/// One of the three planes: brightness, or one of the two colour differences.
class _Plane {
  _Plane(this.width, this.height, this.divisors, this.dc, this.ac) : samples = Float32List(width * height);

  final int width;
  final int height;
  final Float32List samples;

  /// What to divide each value of a transformed block by.
  final Float32List divisors;
  final _Codes dc;
  final _Codes ac;
  int lastDc = 0;
}

class _Encoder {
  _Encoder(this._rgba, this._width, this._height, int quality) {
    final scale = quality < 50 ? 5000 ~/ quality : 200 - quality * 2;
    int scaled(int value) => ((value * scale + 50) ~/ 100).clamp(1, 255);
    _luma = Uint8List.fromList([for (final value in _luminance) scaled(value)]);
    _chroma = Uint8List.fromList([for (final value in _chrominance) scaled(value)]);
  }

  final Uint8List _rgba;
  final int _width;
  final int _height;
  late final Uint8List _luma;
  late final Uint8List _chroma;

  final BytesBuilder _out = BytesBuilder(copy: false);
  final BytesBuilder _scan = BytesBuilder();
  final Float32List _block = Float32List(64);
  final Int32List _levels = Int32List(64);
  int _bits = 0;
  int _bitCount = 0;

  Uint8List encode() {
    final dcLuma = _Codes(_dcLuminanceLengths, _dcValues);
    final acLuma = _Codes(_acLuminanceLengths, _acLuminanceValues);
    final dcChroma = _Codes(_dcChrominanceLengths, _dcValues);
    final acChroma = _Codes(_acChrominanceLengths, _acChrominanceValues);

    _writeHeaders();
    // Colour is stored at half the size, in units of 16 by 16 pixels.
    final columns = (_width + 15) >> 4;
    final rows = (_height + 15) >> 4;
    final y = _Plane(columns * 16, rows * 16, _divisors(_luma), dcLuma, acLuma);
    final cb = _Plane(columns * 8, rows * 8, _divisors(_chroma), dcChroma, acChroma);
    final cr = _Plane(columns * 8, rows * 8, _divisors(_chroma), dcChroma, acChroma);
    _splitColours(y, cb, cr);
    for (var row = 0; row < rows; row++) {
      for (var column = 0; column < columns; column++) {
        for (var i = 0; i < 4; i++) {
          _writeBlock(y, column * 16 + (i & 1) * 8, row * 16 + (i >> 1) * 8);
        }
        _writeBlock(cb, column * 8, row * 8);
        _writeBlock(cr, column * 8, row * 8);
      }
    }
    if (_bitCount > 0) _writeBits(0x7f, 7); // the last byte is filled up with ones
    _out
      ..add(_scan.takeBytes())
      ..add(const [0xff, 0xd9]);
    return _out.takeBytes();
  }

  // ------------------------------------------------------------------ headers

  void _segment(int marker, List<int> data) =>
      _out.add([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff, ...data]);

  void _writeHeaders() {
    _out.add(const [0xff, 0xd8]);
    _segment(0xe0, const [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]); // "JFIF", version 1.1
    _segment(0xdb, [0, for (final i in _zigZag) _luma[i]]);
    _segment(0xdb, [1, for (final i in _zigZag) _chroma[i]]);
    _segment(0xc0, [
      8, _height >> 8, _height & 0xff, _width >> 8, _width & 0xff, //
      3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
    ]);
    _segment(0xc4, [0x00, ..._dcLuminanceLengths, ..._dcValues]);
    _segment(0xc4, [0x10, ..._acLuminanceLengths, ..._acLuminanceValues]);
    _segment(0xc4, [0x01, ..._dcChrominanceLengths, ..._dcValues]);
    _segment(0xc4, [0x11, ..._acChrominanceLengths, ..._acChrominanceValues]);
    _segment(0xda, const [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
  }

  // ------------------------------------------------------------------ pixels

  /// Fills the planes. The last row and column are repeated up to the edge of the last unit.
  void _splitColours(_Plane y, _Plane cb, _Plane cr) {
    for (var row = 0; row < y.height; row++) {
      final line = min(row, _height - 1) * _width;
      for (var column = 0; column < y.width; column++) {
        final from = min(column, _width - 1);
        final at = (line + from) * 4;
        final r = _rgba[at];
        final g = _rgba[at + 1];
        final b = _rgba[at + 2];
        y.samples[row * y.width + column] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
        final half = (row >> 1) * cb.width + (column >> 1);
        cb.samples[half] += (-0.168736 * r - 0.331264 * g + 0.5 * b) / 4;
        cr.samples[half] += (0.5 * r - 0.418688 * g - 0.081312 * b) / 4;
      }
    }
  }

  // ------------------------------------------------------------------ blocks

  /// The fast transform below leaves every value too large by a fixed factor, which is divided out here as well.
  static Float32List _divisors(Uint8List table) {
    double factor(int i) => i == 0 ? 1 : cos(i * pi / 16) * sqrt2;
    return Float32List.fromList([
      for (var i = 0; i < 64; i++) table[i] * factor(i >> 3) * factor(i & 7) * 8,
    ]);
  }

  void _writeBlock(_Plane plane, int left, int top) {
    for (var row = 0; row < 8; row++) {
      final from = (top + row) * plane.width + left;
      for (var column = 0; column < 8; column++) {
        _block[row * 8 + column] = plane.samples[from + column];
      }
    }
    for (var row = 0; row < 8; row++) {
      _transform(row * 8, 1);
    }
    for (var column = 0; column < 8; column++) {
      _transform(column, 8);
    }
    for (var i = 0; i < 64; i++) {
      final natural = _zigZag[i];
      final exact = _block[natural] / plane.divisors[natural];
      _levels[i] = (exact < 0 ? exact - 0.5 : exact + 0.5).toInt(); // much faster than round()
    }

    final difference = _levels[0] - plane.lastDc;
    plane.lastDc = _levels[0];
    _writeLevel(plane.dc, 0, difference);
    var last = 63;
    while (last > 0 && _levels[last] == 0) {
      last--;
    }
    var zeros = 0;
    for (var i = 1; i <= last; i++) {
      if (_levels[i] == 0) {
        zeros++;
        continue;
      }
      for (; zeros > 15; zeros -= 16) {
        _writeCode(plane.ac, 0xf0);
      }
      _writeLevel(plane.ac, zeros, _levels[i]);
      zeros = 0;
    }
    if (last < 63) _writeCode(plane.ac, 0); // nothing but zeros from here
  }

  /// Discrete cosine transform of eight values, [step] apart (Arai, Agui and Nakajima).
  void _transform(int at, int step) {
    final d = _block;
    final i1 = at + step,
        i2 = i1 + step,
        i3 = i2 + step,
        i4 = i3 + step,
        i5 = i4 + step,
        i6 = i5 + step,
        i7 = i6 + step;
    final t0 = d[at] + d[i7], t7 = d[at] - d[i7];
    final t1 = d[i1] + d[i6], t6 = d[i1] - d[i6];
    final t2 = d[i2] + d[i5], t5 = d[i2] - d[i5];
    final t3 = d[i3] + d[i4], t4 = d[i3] - d[i4];

    final even0 = t0 + t3, even3 = t0 - t3;
    final even1 = t1 + t2, even2 = t1 - t2;
    d[at] = even0 + even1;
    d[i4] = even0 - even1;
    final z1 = (even2 + even3) * 0.707106781;
    d[i2] = even3 + z1;
    d[i6] = even3 - z1;

    final odd0 = t4 + t5, odd1 = t5 + t6, odd2 = t6 + t7;
    final z5 = (odd0 - odd2) * 0.382683433;
    final z2 = 0.541196100 * odd0 + z5;
    final z4 = 1.306562965 * odd2 + z5;
    final z3 = odd1 * 0.707106781;
    final z11 = t7 + z3, z13 = t7 - z3;
    d[i5] = z13 + z2;
    d[i3] = z13 - z2;
    d[i1] = z11 + z4;
    d[i7] = z11 - z4;
  }

  // ------------------------------------------------------------------ bits

  void _writeLevel(_Codes codes, int zeros, int level) {
    final size = level.abs().bitLength;
    _writeCode(codes, zeros << 4 | size);
    if (size > 0) _writeBits(level < 0 ? level + (1 << size) - 1 : level, size);
  }

  void _writeCode(_Codes codes, int value) => _writeBits(codes.codes[value], codes.sizes[value]);

  void _writeBits(int bits, int count) {
    _bits = _bits << count | bits;
    _bitCount += count;
    while (_bitCount >= 8) {
      _bitCount -= 8;
      final byte = _bits >> _bitCount & 0xff;
      _scan.addByte(byte);
      if (byte == 0xff) _scan.addByte(0); // so that it is not taken for a marker
    }
    _bits &= (1 << _bitCount) - 1;
  }
}
