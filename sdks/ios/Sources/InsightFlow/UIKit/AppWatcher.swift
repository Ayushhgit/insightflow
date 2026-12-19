#if os(iOS)
#if SWIFT_PACKAGE
import CInsightFlow
#endif
import UIKit

/// Notices what happens in an app made with UIKit or SwiftUI, and tells the client. There is one, for as long as the app
/// runs. Main thread only.
final class AppWatcher: NSObject {
    private static var shared: AppWatcher?

    /// The app is coming to the foreground. It is open once something is on the glass and the app takes input: by then
    /// iOS has also said which link it was opened with.
    private struct Opening {
        let startMs: Int?
    }

    private let client: Client
    private let recorder: Recorder
    private let began = ProcessInfo.processInfo.systemUptime
    /// iOS started the process for some work behind the scenes, a push say. It may wait there for a long time.
    private let beganInBackground = if_process_in_background()
    /// False when the SDK was started later than the app.
    private var isLaunching = true
    private var touches: TouchWatcher?
    private var links: LinkWatcher?
    private var launch: LaunchTimer?
    private var connection: Connection?
    private var isInForeground = false
    private var wasOpened = false
    private var opening: Opening?
    private var windowSize = CGSize.zero

    static func start(_ client: Client, options: InsightFlowOptions) {
        guard shared == nil else { return }
        let watcher = AppWatcher(client)
        shared = watcher
        watcher.start(options)
    }

    private init(_ client: Client) {
        self.client = client
        recorder = Recorder(client: client)
    }

    private func start(_ options: InsightFlowOptions) {
        if_crash_protect_thread()
        let client = self.client
        links = LinkWatcher { client.receive(.link($0)) }
        links?.hookDelegates()
        connection = Connection { name, isOnline in
            client.update(DeviceInfo(["net": name]))
            if isOnline { client.networkIsBack() }
        }

        let touches = TouchWatcher(client: client, recorder: recorder) { [weak self] in self?.noteWindow() }
        if options.captureClicks || options.captureSessions { touches.start() }
        self.touches = touches
        client.onWatching { [recorder] watching in
            touches.update(watching)
            recorder.update(watching)
        }

        let screens = ScreenWatcher.shared
        screens.report = { [weak self] screen in
            self?.noteWindow()
            client.receive(.screen(screen))
            self?.recorder.screenAppeared()
        }
        screens.resized = { [weak self] in
            self?.noteWindow()
            self?.recorder.layoutChanged()
        }
        screens.start(namesControllers: options.captureScreens)

        observe(UIApplication.willEnterForegroundNotification, #selector(enterForeground))
        observe(UIApplication.didBecomeActiveNotification, #selector(becomeActive))
        observe(UIApplication.didEnterBackgroundNotification, #selector(enterBackground))
        observe(UIApplication.willTerminateNotification, #selector(terminate))
        observe(UIResponder.keyboardDidShowNotification, #selector(layoutChanged))
        observe(UIResponder.keyboardDidHideNotification, #selector(layoutChanged))

        guard let app = Windows.application, app.applicationState != .background else { return }
        isLaunching = app.applicationState != .active
        enterForeground()
    }

    private func observe(_ name: Notification.Name, _ selector: Selector) {
        NotificationCenter.default.addObserver(self, selector: selector, name: name, object: nil)
    }

    // MARK: Foreground and background

    @objc private func enterForeground() {
        guard !isInForeground else { return }
        isInForeground = true
        let isCold = !wasOpened
        wasOpened = true
        client.receive(.foreground(cold: isCold))
        guard isCold else { return show(after: nil) }
        // A process that waited in the background has no launch time, unless it was called forward at once.
        let isLaunch = isLaunching && (!beganInBackground || ProcessInfo.processInfo.systemUptime - began < 5)
        launch = LaunchTimer { [weak self] milliseconds in self?.show(after: isLaunch ? milliseconds : nil) }
    }

    /// The first frame is there.
    private func show(after startMs: Int?) {
        launch?.cancel()
        launch = nil
        guard isInForeground else { return }
        opening = Opening(startMs: startMs)
        if Windows.application?.applicationState == .active { return open() }
        // A question of the system can be in front of the app.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.open() }
    }

    @objc private func becomeActive() {
        enterForeground() // an app without scenes is not told about its first time
        links?.hookDelegates()
        open()
    }

    private func open() {
        guard let opening = opening else { return }
        self.opening = nil
        noteWindow()
        client.update(.display(of: Windows.main))
        client.receive(.opened(startMs: opening.startMs))
        recorder.screenAppeared()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { ScreenWatcher.shared.useDefaultName() }
        DispatchQueue.global(qos: .utility).async { [client] in client.update(.graphics()) }
    }

    @objc private func enterBackground() {
        guard isInForeground else { return }
        isInForeground = false
        opening = nil
        launch?.cancel()
        launch = nil
        touches?.reset()
        recorder.pause()
        let app = Windows.application
        var task = UIBackgroundTaskIdentifier.invalid
        let end = {
            if task != .invalid { app?.endBackgroundTask(task) }
            task = .invalid
        }
        task = app?.beginBackgroundTask(withName: "InsightFlow upload", expirationHandler: end) ?? .invalid
        client.enterBackground { DispatchQueue.main.async(execute: end) }
    }

    @objc private func terminate() {
        if isInForeground { client.enterBackground() }
        client.settle()
    }

    // MARK: Layout

    @objc private func layoutChanged() {
        recorder.layoutChanged()
    }

    private func noteWindow() {
        guard let size = Windows.main?.bounds.size, size != windowSize else { return }
        windowSize = size
        client.receive(.window(width: wholeNumber(Double(size.width)), height: wholeNumber(Double(size.height))))
        client.update(DeviceInfo(["vp": DeviceInfo.text(size)]))
    }
}
#endif
