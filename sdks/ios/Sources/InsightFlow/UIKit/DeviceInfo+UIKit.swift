#if os(iOS)
import UIKit

extension DeviceInfo {
    /// What can change while the app runs, and what only UIKit knows. Main thread only.
    static func display(of window: UIWindow?) -> DeviceInfo {
        var info = DeviceInfo()
        if let window = window {
            // The screen does not turn with the device, the window does.
            let screen = window.screen.fixedCoordinateSpace.bounds.size
            info["sc"] = text(screen)
            info["vp"] = text(window.bounds.size)
            info["dpr"] = Double(window.screen.scale)
            info["cs"] = window.traitCollection.userInterfaceStyle == .dark ? "dark" : "light"
        }
        #if targetEnvironment(macCatalyst)
        info["ff"] = "desktop"
        #else
        info["ff"] = UIDevice.current.userInterfaceIdiom == .pad ? "tablet" : "phone"
        info["tp"] = 5
        #endif
        // 17 points is the size of body text unless the user chose another one.
        info["fsz"] = (Double(UIFont.preferredFont(forTextStyle: .body).pointSize) / 17 * 100).rounded() / 100
        info["rm"] = UIAccessibility.isReduceMotionEnabled ? 1 : 0
        info.merge(battery())
        return info
    }

    static func text(_ size: CGSize) -> String {
        "\(wholeNumber(Double(size.width)))x\(wholeNumber(Double(size.height)))"
    }

    private static func battery() -> DeviceInfo {
        var info = DeviceInfo()
        let device = UIDevice.current
        let wasOn = device.isBatteryMonitoringEnabled
        device.isBatteryMonitoringEnabled = true
        // -1 on a simulator
        if device.batteryLevel >= 0 {
            info["bt"] = Int((device.batteryLevel * 100).rounded())
            info["bc"] = device.batteryState == .unplugged ? 0 : 1
        }
        device.isBatteryMonitoringEnabled = wasOn
        return info
    }
}
#endif
