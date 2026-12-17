import Foundation

/// Readable names from the names of types: "OrderHistoryViewController" → "Order history".
enum ScreenName {
    static func from(className: String) -> String {
        // Without generic arguments.
        readable(className.components(separatedBy: "<")[0], without: ["ViewController", "Controller", "VC"])
    }

    /// "UIHostingController<ProductView>" → "Product". nil when what it shows is not a single view of the app.
    static func from(hosting className: String) -> String? {
        let parts = className.components(separatedBy: CharacterSet(charactersIn: "<>"))
        guard parts.count == 3, parts[0].hasSuffix("HostingController"), parts[2].isEmpty, !parts[1].contains(","),
              !["AnyView", "EmptyView"].contains(parts[1]) else { return nil }
        return readable(parts[1], without: ["View", "Screen"])
    }

    private static func readable(_ type: String, without suffixes: [String]) -> String {
        // Without the module in front.
        var name = type.components(separatedBy: ".").last ?? type
        if let suffix = suffixes.first(where: { name.hasSuffix($0) }) { name.removeLast(suffix.count) }
        let words = split(name)
        guard let first = words.first else { return "Main" }
        // Short forms such as FAQ stay as they are.
        return ([first] + words.dropFirst().map { $0.uppercased() == $0 ? $0 : $0.lowercased() }).joined(separator: " ")
    }

    /// "HTMLPageView2" → ["HTML", "Page", "View2"]
    private static func split(_ name: String) -> [String] {
        var words: [String] = []
        var word = ""
        let letters = Array(name)
        for (i, letter) in letters.enumerated() {
            let isStart = letter.isUppercase && i > 0
                && (!letters[i - 1].isUppercase || (i + 1 < letters.count && letters[i + 1].isLowercase))
            if (isStart || letter == "_"), !word.isEmpty {
                words.append(word)
                word = ""
            }
            if letter != "_" { word.append(letter) }
        }
        return word.isEmpty ? words : words + [word]
    }
}
