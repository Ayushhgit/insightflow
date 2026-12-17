#if SWIFT_PACKAGE
import CInsightFlow
#endif
import Foundation

/// Catches what ends the process. The report is written while it dies and read on the next launch.
enum CrashReporter {
    private static let name = "crash.txt"
    private static var previous: (@convention(c) (NSException) -> Void)?
    private static var isInstalled = false
    /// Gives the last events a moment to reach the disk.
    private static var settle: () -> Void = {}

    /// Runs on the client's queue. Handlers that others installed before are called after ours.
    static func install(in storage: Storage, settle: @escaping () -> Void) {
        storage.prepare()
        self.settle = settle
        if_crash_install(storage.path(name).path)
        if_crash_note_images()
        guard !isInstalled else { return }
        isInstalled = true
        previous = NSGetUncaughtExceptionHandler()
        NSSetUncaughtExceptionHandler { CrashReporter.record($0) }
    }

    static func uninstall() {
        // The exception handler stays, in case someone chained to it: without `if_crash_install` it writes nothing.
        if_crash_uninstall()
    }

    /// Libraries can be loaded at any time; called now and then so that reports can name them.
    static func noteImages() {
        if isInstalled { if_crash_note_images() }
    }

    private static func record(_ exception: NSException) {
        let addresses = exception.callStackReturnAddresses.map { $0.uintValue }
        if_crash_write_exception(exception.name.rawValue, exception.reason ?? "", addresses, Int32(addresses.count))
        settle()
        previous?(exception)
    }

    /// The report the last process left, if it crashed.
    static func takeReport(from storage: Storage) -> (error: ErrorReport, ms: Int64)? {
        guard let text = try? String(contentsOf: storage.path(name), encoding: .utf8) else { return nil }
        storage.remove(name)
        if_crash_note_images()
        return parse(text)
    }

    static func parse(_ text: String) -> (error: ErrorReport, ms: Int64)? {
        var facts: [Substring: Substring] = [:]
        var frames: [StackTrace.Frame] = []
        for line in text.split(separator: "\n") {
            let parts = line.split(separator: " ", maxSplits: 1)
            guard parts.count == 2 else { continue }
            if parts[0] == "frame" {
                if let frame = StackTrace.Frame(parts[1]) { frames.append(frame) }
            } else {
                facts[parts[0]] = parts[1]
            }
        }
        guard let time = facts["time"].flatMap({ Int64($0) }) else { return nil }
        let reason = facts["reason"].map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        let message: String
        var source = ""
        if let exception = facts["exception"] {
            message = reason.isEmpty ? String(exception) : "\(exception): \(reason)"
        } else if reason.isEmpty {
            let signal = facts["signal"].flatMap { Int32($0) } ?? 0
            message = describe(signal, address: facts["address"].flatMap { UInt($0) } ?? .max)
        } else {
            let parts = split(reason)
            source = parts.source
            message = parts.message
        }
        if source.isEmpty { source = StackTrace.origin(of: frames) ?? "" }
        return (ErrorReport(message: message, source: source, stack: StackTrace.describe(frames), fatal: true), time)
    }

    /// Swift writes "CornerShop/Cart.swift:41: Fatal error: Cart total is not a number".
    private static func split(_ reason: String) -> (source: String, message: String) {
        guard let place = reason.range(of: "^\\S[^:]*:\\d+: ", options: .regularExpression) else { return ("", reason) }
        return (String(reason[place].dropLast(2)), String(reason[place.upperBound...]))
    }

    private static func describe(_ signal: Int32, address: UInt) -> String {
        switch signal {
        case SIGTRAP, SIGILL: return "A runtime check failed: a nil was unwrapped, an index was out of range or a number overflowed"
        case SIGSEGV, SIGBUS: return address < 0x10000 ? "Bad memory access (null pointer)" : "Bad memory access"
        case SIGABRT: return "Aborted"
        case SIGFPE: return "Arithmetic error"
        case SIGSYS: return "Bad system call"
        default: return "Signal \(signal)"
        }
    }
}
