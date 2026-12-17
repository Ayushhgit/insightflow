import Metal
import SwiftUI
import UIKit

let start = Date()
var logFile: FileHandle?
func log(_ s: String) {
    let line = "PROBE \(String(format: "%.3f", Date().timeIntervalSince(start))) \(s)\n"
    FileHandle.standardOutput.write(line.data(using: .utf8)!)
    logFile?.write(line.data(using: .utf8)!)
}
let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
var mode: String { ProcessInfo.processInfo.environment["MODE"] ?? "url" }

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let path = documents.appendingPathComponent("log.txt")
        if !FileManager.default.fileExists(atPath: path.path) { FileManager.default.createFile(atPath: path.path, contents: nil) }
        logFile = try? FileHandle(forWritingTo: path)
        logFile?.seekToEndOfFile()
        log("=== mode \(mode) didFinishLaunching state=\(application.applicationState.rawValue) options=\(String(describing: o)) scenes=\(application.connectedScenes.count)")
        log("process start \(Date().timeIntervalSince1970 - probe_process_start()) s ago")
        hookSceneInit()
        for n in [UIApplication.didFinishLaunchingNotification, UIApplication.willEnterForegroundNotification, UIApplication.didBecomeActiveNotification,
                  UIApplication.willResignActiveNotification, UIApplication.didEnterBackgroundNotification, UIScene.willConnectNotification,
                  UIScene.willEnterForegroundNotification, UIScene.didActivateNotification, UIWindow.didBecomeVisibleNotification, UIWindow.didBecomeKeyNotification] {
            NotificationCenter.default.addObserver(forName: n, object: nil, queue: nil) { note in
                log("note \(n.rawValue) object=\(type(of: note.object ?? "")) delegate=\((note.object as? UIScene)?.delegate.map { "\(type(of: $0))" } ?? "-") info=\(note.userInfo ?? [:])")
            }
        }
        return true
    }
}

func hookSceneInit() {
    let sel = NSSelectorFromString("initWithSession:connectionOptions:")
    for cls in [UIScene.self, UIWindowScene.self] as [AnyClass] {
        guard let m = class_getInstanceMethod(cls, sel) else { log("no init on \(cls)"); continue }
        typealias Fn = @convention(c) (Unmanaged<AnyObject>, Selector, Unmanaged<AnyObject>, Unmanaged<AnyObject>) -> Unmanaged<AnyObject>?
        var original: IMP!
        let block: @convention(block) (Unmanaged<AnyObject>, Unmanaged<AnyObject>, Unmanaged<AnyObject>) -> Unmanaged<AnyObject>? = { me, session, options in
            let o = options.takeUnretainedValue() as? UIScene.ConnectionOptions
            log("\(cls).init hook urls=\(o?.urlContexts.map { $0.url.absoluteString } ?? []) activities=\(o?.userActivities.count ?? -1) source=\(o?.sourceApplication ?? "-")")
            return unsafeBitCast(original, to: Fn.self)(me, sel, session, options)
        }
        original = method_setImplementation(m, imp_implementationWithBlock(block))
        log("hooked init on \(cls) own=\(cls == UIScene.self)")
        if cls == UIWindowScene.self, class_getInstanceMethod(UIScene.self, sel) == m { log("UIWindowScene inherits init") }
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        log("delegate willConnectTo urls=\(options.urlContexts.map { $0.url.absoluteString }) appState=\(UIApplication.shared.applicationState.rawValue)")
        let w = UIWindow(windowScene: scene as! UIWindowScene)
        w.rootViewController = UINavigationController(rootViewController: HomeViewController())
        w.makeKeyAndVisible()
        window = w
        switch mode {
        case "probe": DispatchQueue.main.asyncAfter(deadline: .now() + 2) { Probe(w).run() }
        case "trap": arm { let a = [1, 2, 3]; print(a[Int(CommandLine.argc) + 5]) }
        case "fatal": arm { fatalError("Cart total is not a number") }
        case "nil": arm { let s: String? = CommandLine.argc > 50 ? "x" : nil; print(s!) }
        case "exception": arm { NSException(name: .invalidArgumentException, reason: "Cart total is not a number", userInfo: nil).raise() }
        default: DispatchQueue.main.asyncAfter(deadline: .now() + 4) { log("url mode done"); exit(0) }
        }
    }
    func arm(_ crash: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            probe_crash_install(documents.appendingPathComponent("log.txt").path)
            NSSetUncaughtExceptionHandler { e in log("exception \(e.name.rawValue) \(e.reason ?? "") frames=\(e.callStackReturnAddresses.count)\n" + e.callStackSymbols.prefix(14).joined(separator: "\n")) }
            crash()
        }
    }
    func scene(_ scene: UIScene, openURLContexts c: Set<UIOpenURLContext>) { log("delegate openURLContexts \(c.map { $0.url.absoluteString }) appState=\(UIApplication.shared.applicationState.rawValue)") }
    func sceneWillEnterForeground(_ scene: UIScene) { log("delegate sceneWillEnterForeground") }
    func sceneDidBecomeActive(_ scene: UIScene) { log("delegate sceneDidBecomeActive") }
}

class HomeViewController: UIViewController {
    override func viewDidLoad() {
        view.backgroundColor = .systemTeal
        let b = UIButton(type: .system)
        b.setTitle("Cart", for: .normal)
        b.frame = CGRect(x: 40, y: 200, width: 120, height: 44)
        view.addSubview(b)
        let l = UILabel(frame: CGRect(x: 40, y: 260, width: 300, height: 30))
        l.text = "Filter coffee"
        view.addSubview(l)
        let t = UITextField(frame: CGRect(x: 40, y: 320, width: 300, height: 40))
        t.placeholder = "Coupon code"
        t.text = "SECRET"
        t.borderStyle = .roundedRect
        t.tag = 7
        view.addSubview(t)
        title = "Corner"
        log("AX off labels: button=\(b.accessibilityLabel ?? "nil") label=\(l.accessibilityLabel ?? "nil") field=\(t.accessibilityLabel ?? "nil")/\(t.accessibilityValue ?? "nil")")
    }
    override func viewDidAppear(_ animated: Bool) { super.viewDidAppear(animated); log("Home viewDidAppear bundle=\(Bundle(for: type(of: self)).bundlePath == Bundle.main.bundlePath)") }
}

struct ProductView: View {
    @State var n = 0
    @State var on = true
    @State var text = "typed text"
    @State var secret = "hidden"
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Filter coffee").font(.largeTitle).accessibilityIdentifier("title")
                Image(systemName: "cup.and.saucer.fill").font(.system(size: 60)).foregroundColor(.brown)
                Text("In cart: \(n)")
                Button("Add to cart") { n += 1 }.accessibilityIdentifier("add-to-cart").buttonStyle(.borderedProminent)
                Button(action: {}) { HStack { Image(systemName: "ruler"); Text("Size guide") } }.accessibilityIdentifier("size-guide")
                Toggle("Gift wrap", isOn: $on)
                TextField("Coupon", text: $text).textFieldStyle(.roundedBorder)
                SecureField("Password", text: $secret).textFieldStyle(.roundedBorder)
                HStack { Text("row"); Spacer(); Text("tap me") }.contentShape(Rectangle()).onTapGesture { n += 2 }
                LinearGradient(colors: [.red, .blue], startPoint: .leading, endPoint: .trailing).frame(height: 40)
            }.padding()
        }
        .onAppear { log("Product onAppear") }.onDisappear { log("Product onDisappear") }
        .navigationTitle("Product")
    }
}

struct ListScreen: View {
    var body: some View {
        NavigationView { List(0..<4) { i in NavigationLink("Row number \(i)") { Text("detail") } }.navigationTitle("List") }.navigationViewStyle(.stack)
            .onAppear { log("List onAppear") }.onDisappear { log("List onDisappear") }
    }
}
