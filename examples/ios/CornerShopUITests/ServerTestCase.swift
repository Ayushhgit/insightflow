import XCTest

/// For checks that need no dashboard: the uploads go to a small server inside the test.
class ServerTestCase: ShopTestCase {
    var server: SmallServer!

    /// The first event with this name that looks like the one meant. Waits for it.
    func event(_ name: String, where matches: ([String: Any]) -> Bool = { _ in true }) -> [String: Any]? {
        let end = Date(timeIntervalSinceNow: 30)
        repeat {
            if let event = server.events.first(where: { $0["n"] as? String == name && matches(properties(of: $0)) }) { return event }
            pause(0.5)
        } while Date() < end
        XCTFail("no \(name) among \(server.events.map { $0["n"] as? String ?? "?" })")
        return nil
    }

    func properties(of event: [String: Any]?) -> [String: Any] {
        event?["pr"] as? [String: Any] ?? [:]
    }
}
