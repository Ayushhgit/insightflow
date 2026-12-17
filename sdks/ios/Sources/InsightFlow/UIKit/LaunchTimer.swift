#if os(iOS)
import UIKit

/// Waits for the first frame of the app.
final class LaunchTimer: NSObject {
    private static let patience = 10.0

    private let began = ProcessInfo.processInfo.systemUptime
    private let done: (_ milliseconds: Int?) -> Void
    private var displayLink: CADisplayLink?
    private var frames = 0

    /// `done` is called once, with the time since the process started; with nil when no window appeared.
    init(done: @escaping (_ milliseconds: Int?) -> Void) {
        self.done = done
        super.init()
        displayLink = CADisplayLink(target: self, selector: #selector(tick))
        displayLink?.add(to: .main, forMode: .common)
    }

    @objc private func tick() {
        if Windows.main?.rootViewController?.viewIfLoaded?.window != nil { frames += 1 }
        // The display calls again once it has shown what was there the first time.
        if frames >= 2 {
            finish(LaunchTime.now())
        } else if ProcessInfo.processInfo.systemUptime - began > LaunchTimer.patience {
            finish(nil)
        }
    }

    private func finish(_ milliseconds: Int?) {
        displayLink?.invalidate()
        displayLink = nil
        done(milliseconds)
    }
}
#endif
