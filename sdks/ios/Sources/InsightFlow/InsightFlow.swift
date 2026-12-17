import Foundation

/// InsightFlow: who uses your app, on what device, for how long, and what they do in it.
///
///     InsightFlow.start(projectId: "if_...", apiHost: "https://insightflow.example.com")
///
/// Every method can be called from any thread, and before `start`: calls are kept until the SDK is ready. Nothing here
/// throws or blocks.
@objc(InsightFlow)
public final class InsightFlow: NSObject {
    /// The version of this SDK.
    @objc public static let sdkVersion = "0.1.0"

    /// Starts tracking. Call it once, as early as possible: in `application(_:didFinishLaunchingWithOptions:)`, or in
    /// `init()` of a SwiftUI `App`.
    ///
    /// - Parameters:
    ///   - projectId: the public key of the project, from Settings → Tracking in the dashboard.
    ///   - apiHost: the address of your InsightFlow server.
    @objc public static func start(projectId: String, apiHost: String, options: InsightFlowOptions? = nil) {
        Client.shared.start(projectId: projectId, apiHost: apiHost, options: options ?? InsightFlowOptions())
    }

    /// Starts with `InsightFlowProjectID` and `InsightFlowAPIHost` from the app's Info.plist.
    @objc public static func start(options: InsightFlowOptions? = nil) {
        func value(_ key: String) -> String { Bundle.main.object(forInfoDictionaryKey: key) as? String ?? "" }
        start(projectId: value("InsightFlowProjectID"), apiHost: value("InsightFlowAPIHost"), options: options)
    }

    /// Reports a screen. UIKit screens report themselves, SwiftUI has `.insightFlowScreen("Cart")`.
    ///
    /// Use the name of the screen, not its data: "Order", never "Order 8231".
    @objc(screen:properties:)
    public static func screen(_ name: String, _ properties: [String: Any] = [:]) {
        if let screen = Screen(name, Properties(properties)) { Platform.show(screen) }
    }

    /// Reports something that happened in your app.
    ///
    ///     InsightFlow.track("checkout_started", ["items": 3, "total": 540])
    @objc(track:properties:)
    public static func track(_ event: String, _ properties: [String: Any] = [:]) {
        let name = event.trimmingCharacters(in: .whitespacesAndNewlines)
        if !name.isEmpty { Client.shared.receive(.track(name: name, Properties(properties))) }
    }

    /// Says who is using the app, by your own id for them. Call it when they sign in and when the app starts signed in.
    @objc(identify:traits:)
    public static func identify(_ userId: String, _ traits: [String: Any] = [:]) {
        if !userId.isEmpty { Client.shared.receive(.identify(user: userId, Properties(traits))) }
    }

    /// Reports an error your app caught. Crashes are reported without your help.
    public static func captureError(
        _ error: Error, _ properties: [String: Any] = [:], file: StaticString = #fileID, line: UInt = #line
    ) {
        Client.shared.capture(error, properties, source: "\(file):\(line)")
    }

    /// Forgets the person: a new visitor and a new visit begin. Call it when they sign out.
    @objc public static func reset() {
        Client.shared.receive(.reset)
    }

    /// Records the answer to your consent question; it is remembered. `false` stops tracking and deletes what was stored.
    @objc public static func setConsent(_ granted: Bool) {
        Client.shared.setConsent(granted)
    }

    /// Uploads what is waiting now instead of within the next 15 seconds.
    @objc public static func flush() {
        Client.shared.flush()
    }
}

/// Objective-C has no default values.
public extension InsightFlow {
    @available(swift, obsoleted: 1.0)
    @objc(start)
    static func startFromInfoPlist() { start() }

    @available(swift, obsoleted: 1.0)
    @objc(startWithProjectId:apiHost:)
    static func start(projectId: String, host: String) { start(projectId: projectId, apiHost: host) }

    @available(swift, obsoleted: 1.0)
    @objc(screen:)
    static func screenOnly(_ name: String) { screen(name) }

    @available(swift, obsoleted: 1.0)
    @objc(track:)
    static func trackOnly(_ event: String) { track(event) }

    @available(swift, obsoleted: 1.0)
    @objc(identify:)
    static func identifyOnly(_ userId: String) { identify(userId) }

    @available(swift, obsoleted: 1.0)
    @objc(captureError:properties:)
    static func captureObjCError(_ error: NSError, properties: [String: Any]) {
        Client.shared.capture(error, properties, source: "")
    }

    @available(swift, obsoleted: 1.0)
    @objc(captureError:)
    static func captureObjCError(_ error: NSError) {
        Client.shared.capture(error, [:], source: "")
    }
}
