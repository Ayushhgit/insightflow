/// 0...1 for a string, the same on every platform (32-bit FNV-1a): decides which installs are tracked and which sessions
/// are recorded.
func unit(_ text: String) -> Double {
    var hash: UInt32 = 2_166_136_261
    for byte in text.utf8 {
        hash ^= UInt32(byte)
        hash = hash &* 16_777_619
    }
    return Double(hash) / 4_294_967_295
}
