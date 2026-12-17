import Foundation

extension ErrorReport {
    /// "CartError: empty", or "NSURLErrorDomain -1009: The Internet connection appears to be offline."
    static func message(of error: Error) -> String {
        let bridged = error as NSError
        let type = Swift.type(of: error)
        // Foundation files Swift's own errors under the name of their type; what it says about them is of no use.
        guard bridged.domain == String(reflecting: type) else {
            return "\(bridged.domain) \(bridged.code): \(bridged.localizedDescription)"
        }
        return "\(type): \((error as? LocalizedError)?.errorDescription ?? "\(error)")"
    }
}
