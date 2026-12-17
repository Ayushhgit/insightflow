import Foundation

enum Ids {
    static func uuid() -> String {
        UUID().uuidString.lowercased()
    }

    /// Starts with the time in base 36: the server reads the start of the session from it.
    static func session(at ms: Int64) -> String {
        "\(String(ms, radix: 36))-\(hex(6))"
    }

    static func view() -> String {
        hex(10)
    }

    private static func hex(_ bytes: Int) -> String {
        (0..<bytes).map { _ in String(format: "%02x", Int.random(in: 0...255)) }.joined()
    }
}
