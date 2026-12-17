import Foundation
import XCTest
@testable import InsightFlow

extension Moment {
    /// Seconds after a fixed point in time.
    static func at(_ seconds: Double) -> Moment {
        Moment(ms: 1_765_432_100_000 + Int64((seconds * 1000).rounded()), up: 5000 + seconds)
    }
}

extension Event {
    var fields: [String: Any] { object(json) }
    var name: String { fields["n"] as? String ?? "" }
    var url: String { fields["url"] as? String ?? "" }
    var properties: [String: Any] { fields["pr"] as? [String: Any] ?? [:] }

    static func sample(_ i: Int, session: String = "mj10oyeg-1f2e3d4c5b6a", at ms: Int64 = Moment.at(0).ms, visitor: Visitor = .sample) -> Event {
        Event(visitor: visitor, session: session, ms: ms, json: "{\"u\":\"event-\(i)-0000\",\"n\":\"e\(i)\",\"s\":\"\(session)\"}")
    }
}

extension Visitor {
    static let sample = Visitor(id: "6f0c1c0e-6f0e-4b57-9a30-0f5b7c0f5a11", firstSeen: 1_765_432_000_000, visits: 1)
}

func object(_ json: String) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any] ?? [:]
}

/// A folder of its own for each test.
func temporaryFolder() -> URL {
    FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
}

/// Stands in for the network: remembers what was posted and answers when told to.
final class FakeServer {
    private let lock = NSLock()
    private var waiting: [(body: Data, reply: (Reply) -> Void)] = []
    private var all: [Data] = []

    lazy var post: Post = { [unowned self] body, reply in
        self.lock.lock()
        self.waiting.append((body, reply))
        self.all.append(body)
        self.lock.unlock()
    }

    var bodies: [Data] {
        lock.lock()
        defer { lock.unlock() }
        return all
    }

    var heads: [[String: Any]] {
        bodies.map { object(String(decoding: $0.prefix { $0 != 10 }, as: UTF8.self)) }
    }

    func answer(_ status: Int = 200, _ json: String = "{\"ok\":1,\"accepted\":1,\"config\":{}}") {
        take()?(.answer(status: status, body: Data(json.utf8)))
    }

    func loseConnection() {
        take()?(.nothing)
    }

    private func take() -> ((Reply) -> Void)? {
        lock.lock()
        defer { lock.unlock() }
        return waiting.isEmpty ? nil : waiting.removeFirst().reply
    }
}

/// One frame of an upload, unpacked.
struct Frame {
    let number: UInt32
    let events: [[String: Any]]

    static func all(in data: Data) -> [Frame] {
        var rest = Data(data)
        var frames: [Frame] = []
        while rest.count >= 8 {
            let head = rest.prefix(8).reduce(UInt64(0)) { $0 << 8 | UInt64($1) }
            let number = UInt32(head >> 32), length = Int(head & 0xffff_ffff)
            let payload = Data(rest.dropFirst(8).prefix(length))
            // The foundation unpacks what is between the header and the checksum of a gzip file.
            let isPacked = number & 0x8000_0000 == 0
            let json = isPacked ? (try? (Data(payload.dropFirst(10).dropLast(8)) as NSData).decompressed(using: .zlib)) as Data? : payload
            let events = json.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [[String: Any]]
            frames.append(Frame(number: number & 0x7fff_ffff, events: events ?? []))
            rest = Data(rest.dropFirst(8 + length))
        }
        return frames
    }
}
