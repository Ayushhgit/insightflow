import Foundation

/// One visit. It ends after 30 minutes without activity or after 24 hours.
struct Session: Codable, Equatable {
    static let idle: Int64 = 30 * 60_000
    static let longest: Int64 = 24 * 60 * 60_000

    let id: String
    let start: Int64
    var last: Int64
    /// How often the app was started again during the visit. Replay frames are numbered per start, see ReplayWriter.
    var restarts = 0
    var replayBytes = 0

    init(at ms: Int64) {
        id = Ids.session(at: ms)
        start = ms
        last = ms
    }

    func isOver(at ms: Int64) -> Bool {
        ms - last >= Session.idle || ms - start >= Session.longest
    }
}

/// An install, as the server counts visitors.
struct Visitor: Codable, Equatable {
    let id: String
    let firstSeen: Int64
    var visits = 0

    init(at ms: Int64) {
        id = Ids.uuid()
        firstSeen = ms
    }

    init(id: String, firstSeen: Int64, visits: Int) {
        self.id = id
        self.firstSeen = firstSeen
        self.visits = visits
    }
}

/// A screen, as the app names it.
struct Screen: Codable, Equatable {
    let name: String
    let properties: String

    init?(_ name: String, _ properties: Properties = .none) {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return nil }
        self.name = String(name.prefix(200))
        self.properties = properties.json
    }
}

/// One showing of a screen.
struct ScreenView: Codable, Equatable {
    let id: String
    let screen: Screen
    let url: String
    /// Foreground time so far, in milliseconds.
    var active = 0.0
}

/// The app came to the foreground.
struct Opening: Codable, Equatable {
    let cold: Bool
    let at: Moment
}

/// What the SDK remembers on the device between launches.
struct Memory: Codable, Equatable {
    var visitor: Visitor
    var user: String?
    var session: Session?
    /// When the process that wrote this had started the SDK: tells processes apart.
    var launch: Int64?
    /// The app was opened, but its first frame is not there yet and `$app_open` is still to come.
    var opening: Opening?
    /// The screen on display, and since when the time on it has not been reported (nil in the background). When the process
    /// dies, the next launch files the crash there.
    var view: ScreenView?
    var counting: Int64?

    init(at ms: Int64) {
        visitor = Visitor(at: ms)
    }
}
