#if os(iOS)
import UIKit

/// Knows which screen is on display. UIKit screens are found by looking, whenever a view controller appeared or
/// disappeared: that gets sheets right, which leave the screen below in place when they go. SwiftUI screens say it
/// themselves, with `.insightFlowScreen`. Main thread only.
final class ScreenWatcher {
    static let shared = ScreenWatcher()

    private struct Named: Equatable {
        let id: UUID
        var screen: Screen
    }

    private final class Box {
        let screen: Screen

        init(_ screen: Screen) {
            self.screen = screen
        }
    }

    /// What to do with a new screen. The app may name one before it starts the SDK.
    var report: (Screen) -> Void = { Client.shared.receive(.screen($0)) }
    /// Called when a window has changed its size, after the animation.
    var resized: () -> Void = {}

    private var namesControllers = false
    private var hasReported = false
    private var isPlanned = false
    private weak var top: UIViewController?

    /// SwiftUI screens on display, the latest last, and a view inside each of them.
    private var named: [Named] = []
    private let anchors = NSMapTable<NSUUID, UIView>.strongToWeakObjects()
    private var lastNamed: Named?

    /// A name the app gives by hand belongs to the view controller that appears around the same time.
    private var given: (screen: Screen, at: TimeInterval)?
    private let givenNames = NSMapTable<UIViewController, Box>.weakToStrongObjects()

    func start(namesControllers: Bool) {
        self.namesControllers = namesControllers
        lookAfter(#selector(UIViewController.viewDidAppear(_:)))
        lookAfter(#selector(UIViewController.viewDidDisappear(_:)))
        noticeResizing()
        look()
    }

    private func lookAfter(_ selector: Selector) {
        typealias Call = @convention(c) (UIViewController, Selector, Bool) -> Void
        Hook.wrap(UIViewController.self, selector) { original in
            let block: @convention(block) (UIViewController, Bool) -> Void = { [weak self] controller, animated in
                unsafeBitCast(original(), to: Call.self)(controller, selector, animated)
                self?.look()
            }
            return imp_implementationWithBlock(block)
        }
    }

    private func noticeResizing() {
        typealias Call = @convention(c) (UIViewController, Selector, CGSize, UIViewControllerTransitionCoordinator) -> Void
        let selector = #selector(UIViewController.viewWillTransition(to:with:))
        Hook.wrap(UIViewController.self, selector) { original in
            let block: @convention(block) (UIViewController, CGSize, UIViewControllerTransitionCoordinator) -> Void = {
                [weak self] controller, size, coordinator in
                unsafeBitCast(original(), to: Call.self)(controller, selector, size, coordinator)
                if controller.parent == nil { coordinator.animate(alongsideTransition: nil) { _ in self?.resized() } }
            }
            return imp_implementationWithBlock(block)
        }
    }

    // MARK: Names from the app

    func show(byHand screen: Screen) {
        given = (screen, ProcessInfo.processInfo.systemUptime)
        tell(screen)
    }

    func appeared(_ id: UUID, _ screen: Screen) {
        named.removeAll { $0.id == id }
        named.append(Named(id: id, screen: screen))
        look()
    }

    /// A view can change its name while it is on display.
    func renamed(_ id: UUID, _ screen: Screen) {
        guard let i = named.firstIndex(where: { $0.id == id }), named[i].screen != screen else { return }
        named[i].screen = screen
        look()
    }

    func disappeared(_ id: UUID) {
        named.removeAll { $0.id == id }
        look()
    }

    func anchor(_ id: UUID, at view: UIView) {
        anchors.setObject(view, forKey: id as NSUUID)
    }

    /// An app that never names a screen still gets one, so that time, taps and pictures have a place.
    func useDefaultName() {
        if !hasReported, let screen = Screen("Main") { tell(screen) }
    }

    // MARK: Finding the screen

    /// Once the current round of changes is over: one transition makes several controllers appear and disappear.
    private func look() {
        guard !isPlanned else { return }
        isPlanned = true
        DispatchQueue.main.async {
            self.isPlanned = false
            self.settle()
        }
    }

    private func settle() {
        guard let controller = Windows.main?.rootViewController.map(ScreenWatcher.visible) else { return }
        let isNew = controller !== top
        top = controller

        if let inside = named.last(where: { isNamed($0, in: controller) }) {
            if isNew || inside != lastNamed { tell(inside.screen) }
            lastNamed = inside
        } else if isNew, namesControllers {
            lastNamed = nil
            show(controller)
        }
        given = nil
    }

    /// Whether a SwiftUI screen is inside a controller. Right after it appeared, its view may not be in place yet.
    private func isNamed(_ screen: Named, in controller: UIViewController) -> Bool {
        guard let view = anchors.object(forKey: screen.id as NSUUID), view.window != nil else { return ScreenWatcher.isHosting(controller) }
        return view.isDescendant(of: controller.view)
    }

    private func show(_ controller: UIViewController) {
        if let given = given, ProcessInfo.processInfo.systemUptime - given.at < 1 {
            // Reported already; remembered for when people come back to it.
            givenNames.setObject(Box(given.screen), forKey: controller)
        } else if let name = givenNames.object(forKey: controller) {
            tell(name.screen)
        } else if let screen = ScreenWatcher.name(of: controller).flatMap({ Screen($0) }) {
            tell(screen)
        }
    }

    private static func name(of controller: UIViewController) -> String? {
        let type = String(describing: Swift.type(of: controller))
        return ScreenName.from(hosting: type) ?? (isAppsOwn(controller) ? ScreenName.from(className: type) : nil)
    }

    private func tell(_ screen: Screen) {
        hasReported = true
        report(screen)
    }

    /// The controller that fills the window: the topmost sheet, the selected tab, the top of the stack.
    private static func visible(from root: UIViewController) -> UIViewController {
        var current = root
        // The limit only guards against a container that contains itself.
        for _ in 0..<50 {
            if let sheet = current.presentedViewController, !sheet.isBeingDismissed, !isSystem(sheet) {
                current = sheet
            } else if let inner = content(of: current), inner !== current {
                current = inner
            } else {
                break
            }
        }
        return current
    }

    private static func content(of controller: UIViewController) -> UIViewController? {
        switch controller {
        case let stack as UINavigationController: return stack.topViewController
        case let tabs as UITabBarController: return tabs.selectedViewController
        case let split as UISplitViewController: return split.viewControllers.last
        case let pages as UIPageViewController: return pages.viewControllers?.first
        default:
            guard !isHosting(controller), let view = controller.viewIfLoaded else { return nil }
            // A container made by the app: whatever fills it is the screen.
            return controller.children.last { child in
                guard !isSystem(child), let inner = child.viewIfLoaded, !inner.isHidden, inner.isDescendant(of: view) else { return false }
                return inner.bounds.width * inner.bounds.height >= 0.9 * view.bounds.width * view.bounds.height
            }
        }
    }

    /// Alerts, share sheets, search and the like are part of the screen they cover.
    private static func isSystem(_ controller: UIViewController) -> Bool {
        switch controller {
        case is UINavigationController, is UITabBarController, is UISplitViewController, is UIPageViewController: return false
        default: return !isHosting(controller) && !isAppsOwn(controller)
        }
    }

    private static let appFolder = "/" + Bundle.main.bundleURL.lastPathComponent
    private static var owners: [ObjectIdentifier: Bool] = [:]

    private static func isAppsOwn(_ controller: UIViewController) -> Bool {
        let type: AnyClass = Swift.type(of: controller)
        if let known = owners[ObjectIdentifier(type)] { return known }
        let isOwn = Bundle(for: type).bundlePath.contains(appFolder)
        owners[ObjectIdentifier(type)] = isOwn
        return isOwn
    }

    /// Shows SwiftUI, whose screens name themselves.
    static func isHosting(_ controller: UIViewController) -> Bool {
        var type: AnyClass? = Swift.type(of: controller)
        while let current = type, current != UIViewController.self {
            if NSStringFromClass(current).contains("HostingController") { return true }
            type = class_getSuperclass(current)
        }
        return false
    }
}
#endif
