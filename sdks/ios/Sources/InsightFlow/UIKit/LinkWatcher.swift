#if os(iOS)
import UIKit

/// Notices links that open the app: its own scheme and universal links, with scenes or an app delegate.
final class LinkWatcher {
    private let opened: (Link) -> Void
    private var hooked = Set<ObjectIdentifier>()

    init(opened: @escaping (Link) -> Void) {
        self.opened = opened
        hookScenes()
    }

    /// The delegates exist by the time their scene or app comes to the foreground.
    func hookDelegates() {
        if let delegate = Windows.application?.delegate { hook(app: type(of: delegate)) }
        for scene in Windows.application?.connectedScenes ?? [] {
            if let delegate = scene.delegate { hook(scene: type(of: delegate)) }
        }
    }

    private func open(_ url: URL?, referrer: String? = nil) {
        if let url = url { opened(Link(url: url.absoluteString, referrer: referrer)) }
    }

    private func open(_ context: UIOpenURLContext?) {
        open(context?.url, referrer: context?.options.sourceApplication.map { "ios-app://\($0)" })
    }

    private func open(_ activity: NSUserActivity?) {
        guard let activity = activity, activity.activityType == NSUserActivityTypeBrowsingWeb else { return }
        open(activity.webpageURL, referrer: activity.referrerURL?.absoluteString)
    }

    /// The link that starts an app with scenes is handed to the scene when it is created. That is the same for UIKit and
    /// SwiftUI, whoever the delegate is.
    private func hookScenes() {
        typealias Create = @convention(c) (Unmanaged<AnyObject>, Selector, Unmanaged<AnyObject>, Unmanaged<AnyObject>) -> Unmanaged<AnyObject>?
        let selector = #selector(UIScene.init(session:connectionOptions:))
        Hook.wrap(UIScene.self, selector) { original in
            let block: @convention(block) (Unmanaged<AnyObject>, Unmanaged<AnyObject>, Unmanaged<AnyObject>) -> Unmanaged<AnyObject>? = {
                [weak self] scene, session, options in
                if let options = options.takeUnretainedValue() as? UIScene.ConnectionOptions {
                    self?.open(options.urlContexts.first)
                    options.userActivities.forEach { self?.open($0) }
                }
                return unsafeBitCast(original(), to: Create.self)(scene, selector, session, options)
            }
            return imp_implementationWithBlock(block)
        }
    }

    private func hook(scene type: AnyClass) {
        guard hooked.insert(ObjectIdentifier(type)).inserted else { return }
        typealias Call = @convention(c) (AnyObject, Selector, UIScene, AnyObject) -> Void

        let openURLs = #selector(UISceneDelegate.scene(_:openURLContexts:))
        Hook.wrap(type, openURLs) { original in
            let block: @convention(block) (AnyObject, UIScene, NSSet) -> Void = { [weak self] delegate, scene, contexts in
                self?.open(contexts.anyObject() as? UIOpenURLContext)
                unsafeBitCast(original(), to: Call.self)(delegate, openURLs, scene, contexts)
            }
            return imp_implementationWithBlock(block)
        }
        let carryOn = #selector(UISceneDelegate.scene(_:continue:))
        Hook.wrap(type, carryOn) { original in
            let block: @convention(block) (AnyObject, UIScene, NSUserActivity) -> Void = { [weak self] delegate, scene, activity in
                self?.open(activity)
                unsafeBitCast(original(), to: Call.self)(delegate, carryOn, scene, activity)
            }
            return imp_implementationWithBlock(block)
        }
    }

    private func hook(app type: AnyClass) {
        guard hooked.insert(ObjectIdentifier(type)).inserted else { return }

        typealias Open = @convention(c) (AnyObject, Selector, UIApplication, NSURL, NSDictionary) -> Bool
        let openURL = #selector(UIApplicationDelegate.application(_:open:options:))
        Hook.wrap(type, openURL) { original in
            let block: @convention(block) (AnyObject, UIApplication, NSURL, NSDictionary) -> Bool = { [weak self] delegate, app, url, options in
                let source = options[UIApplication.OpenURLOptionsKey.sourceApplication.rawValue] as? String
                self?.open(url as URL, referrer: source.map { "ios-app://\($0)" })
                return unsafeBitCast(original(), to: Open.self)(delegate, openURL, app, url, options)
            }
            return imp_implementationWithBlock(block)
        }
        typealias Continue = @convention(c) (AnyObject, Selector, UIApplication, NSUserActivity, AnyObject) -> Bool
        let carryOn = #selector(UIApplicationDelegate.application(_:continue:restorationHandler:))
        Hook.wrap(type, carryOn) { original in
            let block: @convention(block) (AnyObject, UIApplication, NSUserActivity, AnyObject) -> Bool = { [weak self] delegate, app, activity, handler in
                self?.open(activity)
                return unsafeBitCast(original(), to: Continue.self)(delegate, carryOn, app, activity, handler)
            }
            return imp_implementationWithBlock(block)
        }
    }
}
#endif
