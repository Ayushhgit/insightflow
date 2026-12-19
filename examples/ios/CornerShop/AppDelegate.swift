import InsightFlow
import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let environment = ProcessInfo.processInfo.environment
        if let key = environment["IF_KEY"], let host = environment["IF_HOST"], !key.isEmpty {
            let options = InsightFlowOptions()
            options.debug = true
            InsightFlow.start(projectId: key, apiHost: host, options: options)
            // IF_CRASH_AT_LAUNCH: the worst moment, when the SDK has read and stored nothing yet.
            if environment["IF_CRASH_AT_LAUNCH"] != nil { fatalError("There is no price list") }
        }
        return true
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.tintColor = .systemIndigo
        window.rootViewController = UINavigationController(rootViewController: HomeViewController())
        window.makeKeyAndVisible()
        self.window = window
    }

    /// cornershop://offers/may leads to the drinks on offer, which is all of them.
    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        (window?.rootViewController as? UINavigationController)?.popToRootViewController(animated: false)
    }
}
