import Foundation

/// What differs between iPhone, iPad and Mac.
enum Platform {
    #if os(iOS)
    #if targetEnvironment(macCatalyst)
    static let name = "macos"
    #else
    static let name = "ios"
    #endif
    static let framework = "ios"
    #elseif os(macOS)
    static let name = "macos"
    static let framework = "macos"
    #else
    #error("InsightFlow supports iOS, iPadOS, Mac Catalyst and macOS")
    #endif

    /// Tells the client what happens in the app from now on.
    static func watch(_ client: Client, options: InsightFlowOptions) {
        onMain { AppWatcher.start(client, options: options) }
    }

    /// A screen that the app names itself.
    static func show(_ screen: Screen) {
        #if os(iOS)
        onMain { ScreenWatcher.shared.show(byHand: screen) }
        #else
        onMain { AppWatcher.show(screen) }
        #endif
    }

    private static func onMain(_ work: @escaping () -> Void) {
        if Thread.isMainThread { work() } else { DispatchQueue.main.async(execute: work) }
    }
}
