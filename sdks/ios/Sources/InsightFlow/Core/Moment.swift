import Foundation

/// A point in time: `ms` (since 1970) for the wire, `up` (seconds since boot) for measuring, because clocks get changed.
struct Moment: Codable, Equatable {
    let ms: Int64
    let up: TimeInterval

    static func now() -> Moment {
        Moment(ms: Int64(Date().timeIntervalSince1970 * 1000), up: ProcessInfo.processInfo.systemUptime)
    }
}
