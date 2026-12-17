#if os(iOS)
import UIKit

/// The windows of the app that people see.
enum Windows {
    /// nil in `init()` of a SwiftUI app, which runs before there is an application.
    static var application: UIApplication? {
        UIApplication.perform(NSSelectorFromString("sharedApplication"))?.takeUnretainedValue() as? UIApplication
    }

    /// The scene people are using.
    static var scene: UIWindowScene? {
        let scenes = (application?.connectedScenes ?? []).compactMap { $0 as? UIWindowScene }.filter { $0.session.role == .windowApplication }
        return scenes.first { $0.activationState == .foregroundActive }
            ?? scenes.first { $0.activationState == .foregroundInactive }
            ?? scenes.first
    }

    /// The window with the app's screens in it, as opposed to one for messages or the like.
    static var main: UIWindow? {
        let windows = visible
        return windows.first { $0.isKeyWindow && $0.rootViewController != nil }
            ?? windows.first { $0.windowLevel == .normal && $0.rootViewController != nil }
            ?? windows.first
    }

    /// Back to front, without the keyboard: it shows what is being typed.
    static var visible: [UIWindow] {
        (scene?.windows ?? []).filter { !$0.isHidden && $0.alpha > 0.01 && !isKeyboard($0) }
            .sorted { $0.windowLevel.rawValue < $1.windowLevel.rawValue }
    }

    static func isKeyboard(_ window: UIWindow) -> Bool {
        let name = NSStringFromClass(type(of: window))
        return name.contains("TextEffects") || name.contains("Keyboard")
    }
}
#endif
