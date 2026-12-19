#if os(iOS)
import UIKit

/// Waits for the first frame of the app.
final class LaunchTimer: NSObject {
    /// Frames without a window before giving up. Frames and not seconds: a slow launch keeps the main thread busy, and
    /// the display then waits with it.
    private static let patience = 600

    private let done: (_ milliseconds: Int?) -> Void
    private var displayLink: CADisplayLink?
    private var frames = 0
    private var waited = 0

    /// `done` is called once, with the time since the process started; with nil when no window appeared. Not at all
    /// after `cancel()`.
    init(done: @escaping (_ milliseconds: Int?) -> Void) {
        self.done = done
        super.init()
        displayLink = CADisplayLink(target: self, selector: #selector(tick))
        displayLink?.add(to: .main, forMode: .common)
    }

    /// The display holds on to the timer until then.
    func cancel() {
        displayLink?.invalidate()
        displayLink = nil
    }

    @objc private func tick() {
        if Windows.main?.rootViewController?.viewIfLoaded?.window != nil { frames += 1 } else { waited += 1 }
        // The display calls again once it has shown what was there the first time.
        if frames >= 2 {
            finish(LaunchTime.now())
        } else if waited > LaunchTimer.patience {
            finish(nil)
        }
    }

    private func finish(_ milliseconds: Int?) {
        cancel()
        done(milliseconds)
    }
}
#endif
