import Foundation

/// What a person sees on a control, without what they would not want to share.
enum Label {
    /// The last one stands for a picture in the text.
    private static let blank = CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "\u{FFFC}"))

    static func tidy(_ text: String) -> String {
        // Nothing beyond this can reach the first 60 characters, unless it is mostly white space.
        var label = String(text.prefix(2000)).components(separatedBy: blank).filter { !$0.isEmpty }.joined(separator: " ")
        label = label.replacingOccurrences(of: "[^\\s@]+@[^\\s@]+", with: "[email]", options: .regularExpression)
        label = label.replacingOccurrences(of: "\\d{6,}", with: "[number]", options: .regularExpression)
        return String(label.prefix(60)).trimmingCharacters(in: .whitespaces)
    }
}
