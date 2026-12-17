#if SWIFT_PACKAGE
import CInsightFlow
#endif
import Foundation

enum LaunchTime {
    /// Longer than this is no launch: the debugger held the process, or it was started in the background.
    private static let longest = 120.0

    /// Milliseconds since the kernel started this process; nil when iOS did so ahead of time, before anyone opened the app.
    static func now() -> Int? {
        let start = if_process_start()
        guard start > 0, !if_process_prewarmed() else { return nil }
        let seconds = Date().timeIntervalSince1970 - start
        return seconds > 0 && seconds < longest ? Int(seconds * 1000) : nil
    }
}
