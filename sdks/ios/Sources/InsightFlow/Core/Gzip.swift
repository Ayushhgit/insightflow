import Foundation
import zlib

enum Gzip {
    /// nil when zlib refuses, which only happens without memory.
    static func compress(_ data: Data) -> Data? {
        var stream = z_stream()
        // 16 more window bits ask for the gzip format. Pictures are compressed already: what is left to gain is the
        // overhead of base64, and the fastest strategy finds all of it.
        let opened = deflateInit2_(
            &stream, Z_BEST_SPEED, Z_DEFLATED, MAX_WBITS + 16, MAX_MEM_LEVEL, Z_HUFFMAN_ONLY,
            ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)
        )
        guard opened == Z_OK else { return nil }
        defer { deflateEnd(&stream) }

        var out = Data(count: Int(deflateBound(&stream, uLong(data.count))))
        let capacity = out.count
        let status = data.withUnsafeBytes { input in
            out.withUnsafeMutableBytes { output -> Int32 in
                stream.next_in = UnsafeMutablePointer(mutating: input.bindMemory(to: Bytef.self).baseAddress)
                stream.avail_in = uInt(input.count)
                stream.next_out = output.bindMemory(to: Bytef.self).baseAddress
                stream.avail_out = uInt(capacity)
                return deflate(&stream, Z_FINISH)
            }
        }
        guard status == Z_STREAM_END else { return nil }
        out.count = Int(stream.total_out)
        return out
    }

    static func checksum(_ bytes: UnsafeRawBufferPointer) -> UInt {
        UInt(crc32(0, bytes.bindMemory(to: Bytef.self).baseAddress, uInt(bytes.count)))
    }
}
