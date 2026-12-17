import Foundation

/// Three or more taps on one spot within a second: someone expected something to happen. A burst is reported once, when it
/// has ended.
struct TapBurst {
    static let window = 1.0
    private static let radius = 30.0

    struct Ended {
        let tap: Tap
        let view: ScreenView?
        let clicks: Int
    }

    private var times: [TimeInterval] = []
    private var first, last: Tap?
    private var view: ScreenView?

    /// Adds a tap. If it does not belong to the burst so far, that one is over.
    mutating func add(_ tap: Tap, on view: ScreenView?, at up: TimeInterval) -> Ended? {
        var ended: Ended?
        if let start = first, let time = times.last,
           up - time > TapBurst.window || hypot(tap.x - start.x, tap.y - start.y) > TapBurst.radius {
            ended = end()
        }
        if first == nil { first = tap }
        times.append(up)
        last = tap
        self.view = view
        return ended
    }

    func isOver(at up: TimeInterval) -> Bool {
        guard let time = times.last else { return false }
        return up - time >= TapBurst.window
    }

    mutating func end() -> Ended? {
        defer { self = TapBurst() }
        let isRage = times.indices.dropFirst(2).contains { times[$0] - times[$0 - 2] <= TapBurst.window }
        guard isRage, let tap = last else { return nil }
        return Ended(tap: tap, view: view, clicks: times.count)
    }
}
