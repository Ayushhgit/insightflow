#if os(iOS)
import UIKit

/// Decides when to take a picture: after a screen appeared, after a tap, once a second while a finger is down or the
/// content is scrolling, and when it has come to rest. Never more than two a second. Main thread only.
final class Recorder {
    private static let minGap = 0.5
    private static let frameTime = 1.0 / 60

    private let client: Client
    private var isOn = false
    private var covers = Covers(maskInputs: true, maskText: false)
    /// When pictures are due, by uptime.
    private var due: [TimeInterval] = []
    private var timer: Timer?
    private var lastPicture: TimeInterval = 0
    /// How long the last picture kept the main thread busy.
    private var cost: TimeInterval = 0
    private var postponed = 0
    private var movement: Timer?
    private weak var scrolling: UIScrollView?

    init(client: Client) {
        self.client = client
    }

    func update(_ watching: Watching) {
        covers = Covers(maskInputs: watching.maskInputs, maskText: watching.maskText)
        guard watching.pictures != isOn else { return }
        isOn = watching.pictures
        if isOn { plan(after: 0.1, 1.1) } else { pause() }
    }

    func screenAppeared() {
        // The second one is for content that arrives late; it is dropped when nothing changed.
        plan(after: 0.4, 1.4)
    }

    func tapped() {
        plan(after: 0.35, 1.35)
    }

    func layoutChanged() {
        plan(after: 0.35)
    }

    func fingerDown(on view: UIView?) {
        guard isOn else { return }
        var candidate = view
        while let current = candidate, !(current is UIScrollView) { candidate = current.superview }
        scrolling = candidate as? UIScrollView
        movement?.invalidate()
        movement = Recorder.timer(every: 1) { [weak self] in self?.moving() }
    }

    /// After a drag the content may roll on for a while.
    func fingerUp(afterDrag: Bool) {
        guard movement != nil else { return }
        movement?.invalidate()
        movement = nil
        guard afterDrag else { return }
        var ticks = 0
        movement = Recorder.timer(every: 0.2) { [weak self] in
            guard let self = self else { return }
            ticks += 1
            if self.isScrolling {
                if ticks % 5 == 0 { self.moving() }
            } else {
                self.movement?.invalidate()
                self.movement = nil
                self.plan(after: 0.1)
            }
        }
    }

    private var isScrolling: Bool {
        scrolling.map { $0.isDragging || $0.isDecelerating } ?? false
    }

    func pause() {
        due = []
        timer?.invalidate()
        movement?.invalidate()
        movement = nil
    }

    private func moving() {
        // Drawing takes longer than a frame on this screen: people would see the scrolling stutter.
        if isScrolling, cost > Recorder.frameTime { return }
        plan(after: 0)
    }

    private func plan(after delays: TimeInterval...) {
        guard isOn else { return }
        let now = ProcessInfo.processInfo.systemUptime
        due = Array((due + delays.map { now + $0 }).sorted().prefix(6))
        schedule()
    }

    private func schedule() {
        timer?.invalidate()
        guard let next = due.first else { return }
        let now = ProcessInfo.processInfo.systemUptime
        let wait = max(next, lastPicture + Recorder.minGap) - now
        timer = Recorder.timer(after: max(0, wait)) { [weak self] in self?.take() }
    }

    private func take() {
        let now = ProcessInfo.processInfo.systemUptime
        due.removeAll { $0 <= now + 0.1 }
        guard isOn, Windows.application?.applicationState != .background else { return pause() }
        if isInTransition, postponed < 10 {
            // Half of one screen and half of the next helps nobody.
            postponed += 1
            due.insert(now + 0.2, at: 0)
            return schedule()
        }
        postponed = 0
        afterCommit { [weak self] in
            guard let self = self, self.isOn else { return }
            let start = ProcessInfo.processInfo.systemUptime
            self.lastPicture = start
            if let picture = Camera.picture(covers: self.covers) { self.client.picture(picture) }
            self.cost = ProcessInfo.processInfo.systemUptime - start
            self.schedule()
        }
    }

    private var isInTransition: Bool {
        var controller = Windows.main?.rootViewController
        while let current = controller {
            if current.transitionCoordinator?.isAnimated == true { return true }
            controller = current.presentedViewController ?? (current as? UINavigationController)?.topViewController
                ?? (current as? UITabBarController)?.selectedViewController ?? current.children.last
        }
        return false
    }

    /// Runs right after Core Animation has handed over this round's changes: then the views are where the screen shows
    /// them, and the main thread is done with everything else.
    private func afterCommit(_ work: @escaping () -> Void) {
        let commitOrder = 2_000_000
        let observer = CFRunLoopObserverCreateWithHandler(nil, CFRunLoopActivity.beforeWaiting.rawValue, false, commitOrder + 1) { _, _ in work() }
        CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
    }

    private static func timer(after delay: TimeInterval = 0, every interval: TimeInterval? = nil, _ work: @escaping () -> Void) -> Timer {
        let timer = Timer(timeInterval: interval ?? delay, repeats: interval != nil) { _ in work() }
        // Also while a finger scrolls, when the default mode stands still.
        RunLoop.main.add(timer, forMode: .common)
        return timer
    }
}
#endif
