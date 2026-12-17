import Darwin
import Foundation

/// Events that wait for their upload: in memory, and line by line in a file, so that neither a crash nor a kill loses them.
final class EventLog {
    static let maxEvents = 500
    /// The server gives anything older a new date.
    static let maxAge: Int64 = 3 * 24 * 60 * 60_000

    private let storage: Storage
    private let name = "events.log"
    private(set) var events: [Event] = []
    /// How many events left the front of the list so far. It can move while an upload is under way.
    private(set) var departed = 0
    private var linesInFile = 0

    init(storage: Storage, now: Int64) {
        self.storage = storage
        guard let text = try? String(contentsOf: storage.path(name), encoding: .utf8) else { return }
        let lines = text.split(separator: "\n")
        linesInFile = lines.count
        // The last line may be cut off when the process was killed while writing it.
        let all = lines.compactMap { EventLog.event(from: $0) }
        events = Array(all.filter { now - $0.ms < EventLog.maxAge }.suffix(EventLog.maxEvents))
    }

    func append(_ event: Event) {
        events.append(event)
        if events.count > EventLog.maxEvents {
            events.removeFirst()
            departed += 1
        }
        // Dropped events stay in the file for a while: rewriting it for every one of them would be slow.
        if linesInFile >= EventLog.maxEvents + 100 {
            rewrite()
        } else {
            storage.prepare()
            write(EventLog.line(for: event))
            linesInFile += 1
        }
    }

    /// Removes events from the front until `departed` is `target`.
    func remove(upTo target: Int) {
        let count = min(max(0, target - departed), events.count)
        guard count > 0 else { return }
        events.removeFirst(count)
        departed += count
        rewrite()
    }

    func removeAll() {
        remove(upTo: departed + events.count)
    }

    private func rewrite() {
        linesInFile = events.count
        if events.isEmpty {
            storage.remove(name)
        } else {
            storage.prepare()
            try? Data(events.map(EventLog.line).joined().utf8).write(to: storage.path(name), options: .atomic)
        }
    }

    /// With plain system calls: FileHandle raises an Objective-C exception when the disk is full.
    private func write(_ line: String) {
        let file = open(storage.path(name).path, O_WRONLY | O_CREAT | O_APPEND, 0o600)
        guard file >= 0 else { return }
        defer { close(file) }
        Array(line.utf8).withUnsafeBytes { _ = Darwin.write(file, $0.baseAddress, $0.count) }
    }

    // Tabs and line breaks are always escaped in JSON, so they can separate the fields.

    private static func line(for event: Event) -> String {
        let visitor = event.visitor
        return "\(visitor.id)\t\(visitor.firstSeen)\t\(visitor.visits)\t\(event.session)\t\(event.ms)\t\(event.json)\n"
    }

    private static func event(from line: Substring) -> Event? {
        let parts = line.split(separator: "\t", omittingEmptySubsequences: false)
        guard parts.count == 6, parts[5].hasSuffix("}"),
              let firstSeen = Int64(parts[1]), let visits = Int(parts[2]), let ms = Int64(parts[4]) else { return nil }
        return Event(
            visitor: Visitor(id: String(parts[0]), firstSeen: firstSeen, visits: visits),
            session: String(parts[3]), ms: ms, json: String(parts[5])
        )
    }
}
