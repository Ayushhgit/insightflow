import Foundation

/// Builds and cleans the URLs the SDK sends. Links that open an app often carry sign-in tokens, so only what is needed to
/// tell where a visit came from is kept.
enum Links {
    /// No fragment, no query except `utm_*`, and no path segments that look like ids or tokens.
    static func clean(_ url: String) -> String {
        let (address, query) = split(url)
        var cleaned: String
        if let scheme = address.range(of: "://") {
            var parts = address[scheme.upperBound...].components(separatedBy: "/")
            // "myapp://token": with a scheme of its own, the first part is as much path as the rest.
            let isWeb = address.lowercased().hasPrefix("http")
            let host = parts[0].components(separatedBy: "@").last ?? ""
            parts[0] = isWeb ? host : withoutToken(host)
            for i in parts.indices.dropFirst() { parts[i] = withoutToken(parts[i]) }
            cleaned = String(address[..<scheme.upperBound]) + parts.joined(separator: "/")
        } else {
            cleaned = address.components(separatedBy: "/").map(withoutToken).joined(separator: "/")
        }
        let kept = campaign(in: query)
        if !kept.isEmpty { cleaned += "?" + kept }
        return cleaned
    }

    /// The `utm_*` parameters of a link, as a query string.
    static func campaign(of url: String) -> String {
        campaign(in: split(url).query)
    }

    /// "Product details" in com.example.shop → "app://com.example.shop/Product%20details".
    static func screen(app: String, name: String, campaign: String = "") -> String {
        let path = name.components(separatedBy: "/").filter { !$0.isEmpty }.map { encode(withoutToken($0)) }.joined(separator: "/")
        return "app://\(app)/\(path)" + (campaign.isEmpty ? "" : "?" + campaign)
    }

    private static func split(_ url: String) -> (address: Substring, query: Substring) {
        let whole = url.prefix { $0 != "#" }
        guard let mark = whole.firstIndex(of: "?") else { return (whole, "") }
        return (whole[..<mark], whole[whole.index(after: mark)...])
    }

    private static func campaign(in query: Substring) -> String {
        query.components(separatedBy: "&").filter { $0.hasPrefix("utm_") }.joined(separator: "&")
    }

    private static func withoutToken(_ segment: String) -> String {
        let text = segment.removingPercentEncoding ?? segment
        return text.count >= 20 && text.contains(where: { $0.isNumber }) ? "[redacted]" : segment
    }

    /// The same characters as JavaScript's encodeURIComponent, which the server was written against.
    private static let plain = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")

    private static func encode(_ segment: String) -> String {
        segment.addingPercentEncoding(withAllowedCharacters: plain) ?? ""
    }
}
