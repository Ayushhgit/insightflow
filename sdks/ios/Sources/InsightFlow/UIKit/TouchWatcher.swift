#if os(iOS)
import UIKit

/// Sees every touch just before the app does, and tells taps from drags. Main thread only.
final class TouchWatcher {
    private static let slop: CGFloat = 10
    private static let longestTap: TimeInterval = 0.5
    private static let sampleGap: TimeInterval = 0.1
    private static let pointsPerDrag = 50

    /// The first finger on the screen.
    private struct Finger {
        let touch: UITouch
        let start: CGPoint
        let began: TimeInterval
        var isAlone = true
        var hasMoved = false
        /// The part of its way that is not recorded yet.
        var way: [DragPoint] = []
        var wayBegan: (up: TimeInterval, ms: Int64)
        var sampled: TimeInterval
    }

    private let client: Client
    private let recorder: Recorder
    private let touched: () -> Void
    private var watching = Watching()
    private var finger: Finger?

    /// `touched` is called when a finger goes down.
    init(client: Client, recorder: Recorder, touched: @escaping () -> Void) {
        self.client = client
        self.recorder = recorder
        self.touched = touched
    }

    func start() {
        typealias Call = @convention(c) (UIWindow, Selector, UIEvent) -> Void
        let selector = #selector(UIWindow.sendEvent(_:))
        Hook.wrap(UIWindow.self, selector) { original in
            let block: @convention(block) (UIWindow, UIEvent) -> Void = { [weak self] window, event in
                if event.type == .touches { self?.see(event, in: window) }
                unsafeBitCast(original(), to: Call.self)(window, selector, event)
            }
            return imp_implementationWithBlock(block)
        }
    }

    func update(_ watching: Watching) {
        self.watching = watching
        if !watching.taps && !watching.pictures { reset() }
    }

    func reset() {
        finger = nil
        recorder.fingerUp(afterDrag: false)
    }

    private func see(_ event: UIEvent, in window: UIWindow) {
        guard watching.taps || watching.pictures else { return }
        for touch in event.touches(for: window) ?? [] {
            switch touch.phase {
            case .began: began(touch, in: window)
            case .moved where touch === finger?.touch: moved(touch, in: window)
            case .ended where touch === finger?.touch: ended(touch, in: window)
            case .cancelled where touch === finger?.touch: reset()
            default: break
            }
        }
    }

    private func began(_ touch: UITouch, in window: UIWindow) {
        if let first = finger, first.touch !== touch, first.touch.phase != .ended, first.touch.phase != .cancelled {
            finger?.isAlone = false
            return
        }
        guard !Windows.isKeyboard(window) else { return }
        touched()
        let now = Moment.now()
        finger = Finger(
            touch: touch, start: touch.location(in: window), began: touch.timestamp,
            wayBegan: (touch.timestamp, now.ms), sampled: touch.timestamp
        )
        finger?.way = [point(of: touch, in: window, after: 0)]
        recorder.fingerDown(on: touch.view)
    }

    private func moved(_ touch: UITouch, in window: UIWindow) {
        guard var finger = finger else { return }
        finger.hasMoved = finger.hasMoved || hasLeft(finger.start, touch, in: window)
        if touch.timestamp - finger.sampled >= TouchWatcher.sampleGap {
            finger.sampled = touch.timestamp
            finger.way.append(point(of: touch, in: window, after: touch.timestamp - finger.wayBegan.up))
        }
        if finger.way.count >= TouchWatcher.pointsPerDrag {
            record(finger)
            finger.way = finger.way.suffix(1).map { DragPoint(x: $0.x, y: $0.y, after: 0) }
            finger.wayBegan = (touch.timestamp, Moment.now().ms)
        }
        self.finger = finger
    }

    private func ended(_ touch: UITouch, in window: UIWindow) {
        guard var finger = finger else { return }
        self.finger = nil
        let isDrag = finger.hasMoved || hasLeft(finger.start, touch, in: window)
        recorder.fingerUp(afterDrag: isDrag)
        if isDrag {
            finger.way.append(point(of: touch, in: window, after: touch.timestamp - finger.wayBegan.up))
            record(finger)
        } else if finger.isAlone, touch.timestamp - finger.began <= TouchWatcher.longestTap {
            tapped(touch, in: window)
        }
    }

    private func hasLeft(_ start: CGPoint, _ touch: UITouch, in window: UIWindow) -> Bool {
        let place = touch.location(in: window)
        return hypot(place.x - start.x, place.y - start.y) >= TouchWatcher.slop
    }

    /// Before the app reacts: what is tapped may be gone afterwards.
    private func tapped(_ touch: UITouch, in window: UIWindow) {
        recorder.tapped()
        let place = touch.location(in: window)
        guard watching.taps, let view = touch.view ?? window.hitTest(place, with: nil) else { return }
        let target = TapTarget(at: place, on: view, in: window)
        let onScreen = Windows.main.map { window.convert(place, to: $0) } ?? place
        client.receive(.tap(Tap(
            x: Double(onScreen.x), y: Double(onScreen.y),
            ex: TouchWatcher.share(place.x, of: target.frame.minX, target.frame.width),
            ey: TouchWatcher.share(place.y, of: target.frame.minY, target.frame.height),
            type: target.type, id: target.id, label: target.label
        )))
    }

    /// How far along the element, 0...1.
    private static func share(_ value: CGFloat, of start: CGFloat, _ length: CGFloat) -> Double {
        let share = Double((value - start) / max(length, 1))
        return share.isFinite ? (min(1, max(0, share)) * 1000).rounded() / 1000 : 0.5
    }

    private func point(of touch: UITouch, in window: UIWindow, after seconds: TimeInterval) -> DragPoint {
        let place = touch.location(in: Windows.main ?? window)
        return DragPoint(x: wholeNumber(Double(place.x)), y: wholeNumber(Double(place.y)), after: wholeNumber(seconds * 1000))
    }

    private func record(_ finger: Finger) {
        if watching.pictures { client.drag(finger.way, from: finger.wayBegan.ms) }
    }
}
#endif
