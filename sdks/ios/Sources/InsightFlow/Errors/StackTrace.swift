#if SWIFT_PACKAGE
import CInsightFlow
#endif
import Foundation

/// Turns addresses into lines a developer can read, such as "CornerShop CartViewController.breakThings() + 84".
enum StackTrace {
    /// Room for the server's 2000 characters.
    private static let maxLines = 40

    /// An address as the crash report stores it: image UUID, offset in the image, image name.
    struct Frame {
        let uuid: String
        let offset: UInt
        let image: String

        init?(_ text: Substring) {
            let parts = text.split(separator: " ", maxSplits: 2)
            guard parts.count == 3, parts[1].hasPrefix("0x"), let offset = UInt(parts[1].dropFirst(2), radix: 16) else { return nil }
            uuid = String(parts[0])
            self.offset = offset
            image = String(parts[2])
        }

        /// The function, when this process has the same build of the image loaded and it was not stripped of its names.
        var symbol: (name: String, delta: UInt)? {
            var buffer = [CChar](repeating: 0, count: 1024)
            var delta: UInt = 0
            guard if_symbol(image, uuid, offset, &buffer, Int32(buffer.count), &delta) else { return nil }
            let name = String(cString: buffer)
            return name.hasSuffix("_mh_execute_header") ? nil : (demangle(name), delta)
        }
    }

    static func describe(_ frames: [Frame]) -> String {
        var lines: [String] = []
        var last = ""
        for frame in frames {
            let symbol = frame.symbol
            let place = "\(frame.image) \(symbol?.name ?? "0x" + String(frame.offset, radix: 16))"
            // A function that calls itself is told once, or a stack overflow would push its cause out of the report.
            if place == last { continue }
            last = place
            lines.append(symbol.map { "\(place) + \($0.delta)" } ?? place)
            if lines.count == maxLines { break }
        }
        // With the build's UUID and the offsets, atos and the dSYM give the line numbers.
        if let app = frames.first(where: { isApp($0.image) }) { lines.append("\(app.image) \(app.uuid)") }
        return lines.joined(separator: "\n")
    }

    /// The frames of addresses in this process.
    static func frames(_ addresses: [UInt]) -> [Frame] {
        addresses.compactMap { address in
            var buffer = [CChar](repeating: 0, count: 256)
            // The call comes before the address it returns to.
            guard address > 1, if_describe_address(address - 1, &buffer, Int32(buffer.count)) else { return nil }
            return Frame(Substring(String(cString: buffer)))
        }
    }

    /// Without the SDK's own functions at the top.
    static func withoutSDK(_ frames: [Frame]) -> [Frame] {
        Array(frames.drop { frame in
            guard let name = frame.symbol?.name else { return false }
            return name.contains("InsightFlow.InsightFlow") || name.contains("InsightFlow.Client")
        })
    }

    /// The topmost function of the app itself, as the place to look at first.
    static func origin(of frames: [Frame]) -> String? {
        for frame in frames where isApp(frame.image) {
            if let symbol = frame.symbol { return symbol.name }
        }
        return nil
    }

    private static let executable = Bundle.main.executableURL?.lastPathComponent ?? ""

    /// Debug builds keep the code in a library next to a small executable.
    private static func isApp(_ image: String) -> Bool {
        image == executable || image == executable + ".debug.dylib"
    }

    /// "$s10CornerShop18CartViewControllerC11breakThingsyyF" → "CornerShop.CartViewController.breakThings() -> ()".
    private static func demangle(_ name: String) -> String {
        guard name.hasPrefix("$s") || name.hasPrefix("_$s") || name.hasPrefix("_T"), let demangler = demangler else { return name }
        guard let text = demangler(name, name.utf8.count, nil, nil, 0) else { return name }
        defer { free(text) }
        return String(cString: text)
    }

    /// Part of the Swift runtime's stable interface, but not of its headers.
    private static let demangler: Demangler? = {
        guard let address = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "swift_demangle") else { return nil }
        return unsafeBitCast(address, to: Demangler.self)
    }()

    private typealias Demangler = @convention(c) (
        UnsafePointer<CChar>, Int, UnsafeMutablePointer<CChar>?, UnsafeMutablePointer<Int>?, UInt32
    ) -> UnsafeMutablePointer<CChar>?
}
