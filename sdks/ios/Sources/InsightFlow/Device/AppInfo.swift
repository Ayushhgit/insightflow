import Foundation

/// The `a` object of an upload: which app this is.
enum AppInfo {
    static let bundleId = Bundle.main.bundleIdentifier ?? "unknown"

    static let json = JSON.object([
        ("pl", Platform.name), ("id", bundleId), ("v", info("CFBundleShortVersionString")), ("b", info("CFBundleVersion")),
        ("fw", Platform.framework), ("sdk", InsightFlow.sdkVersion), ("in", store),
    ])

    private static func info(_ key: String) -> String? {
        Bundle.main.object(forInfoDictionaryKey: key) as? String
    }

    /// Where the app was installed from.
    private static var store: String? {
        #if targetEnvironment(simulator)
        return "development"
        #elseif os(macOS) || targetEnvironment(macCatalyst)
        // Without a receipt it was built here or downloaded from a website.
        guard let receipt = Bundle.main.appStoreReceiptURL, FileManager.default.fileExists(atPath: receipt.path) else { return nil }
        return "app_store"
        #else
        // Apple removes the profile when it signs an app for the App Store or TestFlight.
        if Bundle.main.path(forResource: "embedded", ofType: "mobileprovision") != nil { return "development" }
        return Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt" ? "testflight" : "app_store"
        #endif
    }
}
