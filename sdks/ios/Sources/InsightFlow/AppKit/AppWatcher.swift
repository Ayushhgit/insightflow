#if os(macOS)
import AppKit

/// Notices when a Mac app is in use, and tells the client. Screens, events and errors come from the app itself; taps and
/// pictures are not recorded on the Mac. Main thread only.
final class AppWatcher: NSObject {
    private static var shared: AppWatcher?
    /// Whether the app has named a screen so far.
    private static var hasScreen = false

    private let client: Client
    private var connection: Connection?
    private var isInForeground = false
    private var wasOpened = false

    static func start(_ client: Client, options: InsightFlowOptions) {
        guard shared == nil else { return }
        let watcher = AppWatcher(client)
        shared = watcher
        watcher.start()
    }

    static func show(_ screen: Screen) {
        hasScreen = true
        Client.shared.receive(.screen(screen))
    }

    private init(_ client: Client) {
        self.client = client
    }

    private func start() {
        let client = self.client
        connection = Connection { name, isOnline in
            client.update(DeviceInfo(["net": name]))
            if isOnline { client.networkIsBack() }
        }
        observe(NSApplication.didBecomeActiveNotification, #selector(becomeActive))
        observe(NSApplication.didResignActiveNotification, #selector(resignActive))
        observe(NSApplication.willTerminateNotification, #selector(terminate))
        // nil in init() of a SwiftUI app
        if NSApp?.isActive == true { becomeActive() }
    }

    private func observe(_ name: Notification.Name, _ selector: Selector) {
        NotificationCenter.default.addObserver(self, selector: selector, name: name, object: nil)
    }

    @objc private func becomeActive() {
        guard !isInForeground else { return }
        isInForeground = true
        let isCold = !wasOpened
        wasOpened = true
        client.receive(.foreground(cold: isCold))
        // The windows of a launch come right after this.
        DispatchQueue.main.async { self.opened(isCold: isCold) }
    }

    private func opened(isCold: Bool) {
        let window = NSApp.keyWindow ?? NSApp.windows.first { $0.isVisible }
        if let size = window?.contentView?.bounds.size {
            client.receive(.window(width: wholeNumber(Double(size.width)), height: wholeNumber(Double(size.height))))
        }
        client.update(.display(of: window))
        client.receive(.opened(startMs: isCold ? LaunchTime.now() : nil))
        guard isCold else { return }
        // An app that never names a screen gets one, so that its time has a place.
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [client] in
            if !AppWatcher.hasScreen, let screen = Screen("Main") { client.receive(.screen(screen)) }
        }
        DispatchQueue.global(qos: .utility).async { [client] in client.update(.graphics()) }
    }

    @objc private func resignActive() {
        guard isInForeground else { return }
        isInForeground = false
        client.enterBackground()
    }

    @objc private func terminate() {
        resignActive()
        client.settle()
    }
}

extension DeviceInfo {
    /// Main thread only.
    static func display(of window: NSWindow?) -> DeviceInfo {
        func text(_ size: CGSize) -> String { "\(wholeNumber(Double(size.width)))x\(wholeNumber(Double(size.height)))" }
        var info = DeviceInfo(["ff": "desktop"])
        if let screen = window?.screen ?? NSScreen.main {
            info["sc"] = text(screen.frame.size)
            info["dpr"] = Double(screen.backingScaleFactor)
        }
        if let view = window?.contentView { info["vp"] = text(view.bounds.size) }
        info["cs"] = NSApp.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? "dark" : "light"
        info["rm"] = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 1 : 0
        return info
    }
}
#endif
