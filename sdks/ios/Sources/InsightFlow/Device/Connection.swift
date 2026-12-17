import Network

/// Wi-Fi, mobile data or nothing, and when that changes.
final class Connection {
    private let monitor = NWPathMonitor()

    /// `changed` is called on a queue of its own, first with the current state.
    init(_ changed: @escaping (_ name: String, _ isOnline: Bool) -> Void) {
        monitor.pathUpdateHandler = { path in
            changed(Connection.name(of: path), path.status == .satisfied)
        }
        monitor.start(queue: DispatchQueue(label: "dev.insightflow.network", qos: .utility))
    }

    private static func name(of path: NWPath) -> String {
        guard path.status == .satisfied else { return "none" }
        // A tunnel is neither of the others, and comes first when it is in use.
        if path.usesInterfaceType(.other) { return "vpn" }
        if path.usesInterfaceType(.wifi) { return "wifi" }
        if path.usesInterfaceType(.cellular) { return "cellular" }
        return "ethernet"
    }
}
