#if SWIFT_PACKAGE
import CInsightFlow
#endif
import Foundation
import MachO

/// What a process left behind when it crashed.
struct CrashReport: Equatable {
    let error: ErrorReport
    let ms: Int64
    /// Tells which process it was, see `Memory.launch`.
    let launch: Int64
    /// iOS had started the process for some work in the background: nobody saw it.
    let wasInBackground: Bool
}

/// Catches what ends the process. The report is written while it dies and read on the next launch.
enum CrashReporter {
    /// Whether a report may be kept on the device.
    enum Consent {
        case given
        /// The answer is in this file, and has not been read yet. `isNeeded`: without an answer nothing may be kept.
        case unread(URL, isNeeded: Bool)
    }

    private static let name = "crash.txt"
    private static var previous: (@convention(c) (NSException) -> Void)?
    private static var isInstalled = false
    /// Gives the last events a moment to reach the disk.
    private static var settle: () -> Void = {}

    /// Runs first when the SDK starts, because an app can crash right after that, and again when more is known. Touches
    /// neither the disk nor the main thread for long. Handlers that others installed before are called after ours.
    static func install(in storage: Storage, launch: Int64, consent: Consent, settle: @escaping () -> Void) {
        self.settle = settle
        let report = storage.path(name).path, launch = UInt64(max(0, launch))
        switch consent {
        case .given:
            if_crash_install(report, launch, nil, false)
            if_crash_note_images(false)
        case .unread(let answer, let isNeeded):
            if_crash_install(report, launch, answer.path, isNeeded)
            if_crash_note_images(true)
        }
        guard !isInstalled else { return }
        isInstalled = true
        previous = NSGetUncaughtExceptionHandler()
        NSSetUncaughtExceptionHandler { exception in
            CrashReporter.write(exception)
            CrashReporter.settle()
            CrashReporter.previous?(exception)
        }
    }

    static func uninstall() {
        // The exception handler stays, in case someone chained to it: without `if_crash_install` it writes nothing.
        if_crash_uninstall()
    }

    /// Libraries can be loaded at any time; called now and then so that reports can name them.
    static func noteImages() {
        if isInstalled { if_crash_note_images(false) }
    }

    static func write(_ exception: NSException) {
        if_crash_note_images(false)
        let addresses = exception.callStackReturnAddresses.map { $0.uintValue }
        if_crash_write_exception(exception.name.rawValue, exception.reason ?? "", addresses, Int32(addresses.count))
    }

    /// The report the last process left, if it crashed.
    static func report(in storage: Storage) -> CrashReport? {
        guard let text = try? String(contentsOf: storage.path(name), encoding: .utf8) else { return nil }
        // Temporary: what a process that died at launch wrote.
        NSLog("InsightFlow probe: first image %@", String(cString: _dyld_get_image_name(0)))
        for line in text.split(separator: "\n") { NSLog("InsightFlow probe: %@", String(line)) }
        if_crash_note_images(false)
        return parse(text)
    }

    static func removeReport(in storage: Storage) {
        storage.remove(name)
    }

    static func parse(_ text: String) -> CrashReport? {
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
        func number(_ name: Substring) -> Int64? { facts[name].flatMap { Int64($0) } }
        guard let time = number("time") else { return nil }
        let reason = facts["reason"].map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        let message: String
        var source = ""
        if let exception = facts["exception"] {
            message = reason.isEmpty ? String(exception) : "\(exception): \(reason)"
        } else if reason.isEmpty {
            message = describe(Int32(number("signal") ?? 0), address: facts["address"].flatMap { UInt($0) } ?? .max)
        } else {
            let parts = split(reason)
            source = parts.source
            message = parts.message
        }
        if source.isEmpty { source = StackTrace.origin(of: frames) ?? "" }
        return CrashReport(
            error: ErrorReport(message: message, source: source, stack: StackTrace.describe(frames), fatal: true),
            ms: time, launch: number("launch") ?? time, wasInBackground: facts["background"] != nil
        )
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
