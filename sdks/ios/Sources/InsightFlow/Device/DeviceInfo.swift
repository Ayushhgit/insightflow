import Foundation
import Metal

/// The `d` object of an upload: the device, as far as iOS tells without asking the user for permission.
struct DeviceInfo {
    private var values: [String: Any]

    init(_ values: [String: Any] = [:]) {
        self.values = values
    }

    var fields: [(String, Any?)] {
        values.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }
    }

    subscript(key: String) -> Any? {
        get { values[key] }
        set { values[key] = newValue }
    }

    mutating func merge(_ other: DeviceInfo) {
        values.merge(other.values) { $1 }
    }

    /// What stays the same while the app runs.
    static func system() -> DeviceInfo {
        let process = ProcessInfo.processInfo
        let version = process.operatingSystemVersion
        let patch = version.patchVersion > 0 ? ".\(version.patchVersion)" : ""
        var device = DeviceInfo()
        device["mf"] = "Apple"
        device["mdl"] = ModelNames.name(of: model)
        device["osv"] = "\(version.majorVersion).\(version.minorVersion)\(patch)"
        device["cpu"] = process.processorCount
        // A little less than what is built in is reported.
        device["mem"] = (Double(process.physicalMemory) / 1_073_741_824).rounded(.up)
        device["ln"] = Locale.preferredLanguages.first
        device["lns"] = Locale.preferredLanguages.prefix(6).joined(separator: ",")
        device["tz"] = TimeZone.current.identifier
        #if arch(arm64)
        device["arch"] = "arm64"
        #elseif arch(x86_64)
        device["arch"] = "x86_64"
        #endif
        #if targetEnvironment(simulator)
        device["emu"] = 1
        #endif
        return device
    }

    /// Takes some milliseconds and memory, so it is asked once the app has started, off the main thread.
    static func graphics() -> DeviceInfo {
        var device = DeviceInfo()
        if let gpu = MTLCreateSystemDefaultDevice() {
            device["gpu"] = gpu.name
            device["gv"] = "Apple"
        }
        return device
    }

    /// The hardware identifier, such as "iPhone18,3".
    private static var model: String {
        #if targetEnvironment(simulator)
        return ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] ?? "Simulator"
        #elseif os(macOS) || targetEnvironment(macCatalyst)
        return hardware("hw.model")
        #else
        return hardware("hw.machine")
        #endif
    }

    private static func hardware(_ name: String) -> String {
        var size = 0
        guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 0 else { return "" }
        var value = [CChar](repeating: 0, count: size)
        return sysctlbyname(name, &value, &size, nil, 0) == 0 ? String(cString: value) : ""
    }
}
