import Foundation

/// Writes JSON from whatever an app passes as properties. Unlike JSONSerialization it never raises an Objective-C
/// exception: values JSON has no word for become text, infinite numbers become null.
enum JSON {
    /// Deeper structures are cut off: they are either a mistake or far over the size limit.
    private static let maxDepth = 12

    static func text(_ value: Any?) -> String {
        var out = ""
        write(value, to: &out, depth: 0)
        return out
    }

    /// An object from pairs, in the given order. Pairs without a value are left out.
    static func object(_ pairs: [(String, Any?)]) -> String {
        var out = "{"
        for (key, value) in pairs {
            guard let value = value else { continue }
            if out.count > 1 { out += "," }
            quote(key, to: &out)
            out += ":"
            write(value, to: &out, depth: 1)
        }
        return out + "}"
    }

    private static func write(_ value: Any?, to out: inout String, depth: Int) {
        guard let value = value, depth < maxDepth else {
            out += "null"
            return
        }
        switch value {
        case let raw as Raw:
            out += raw.json
        case let string as String:
            quote(string, to: &out)
        case let number as NSNumber:
            out += text(of: number)
        case let object as [String: Any]:
            out += "{"
            // Sorted, so that the same properties always give the same text (see Tracker.show).
            for (i, pair) in object.sorted(by: { $0.key < $1.key }).enumerated() {
                if i > 0 { out += "," }
                quote(pair.key, to: &out)
                out += ":"
                write(pair.value, to: &out, depth: depth + 1)
            }
            out += "}"
        case let list as [Any]:
            out += "["
            for (i, item) in list.enumerated() {
                if i > 0 { out += "," }
                write(item, to: &out, depth: depth + 1)
            }
            out += "]"
        case is NSNull:
            out += "null"
        case let date as Date:
            quote(ISO8601DateFormatter().string(from: date), to: &out)
        case let url as URL:
            quote(url.absoluteString, to: &out)
        default:
            let mirror = Mirror(reflecting: value)
            if mirror.displayStyle == .optional {
                write(mirror.children.first?.value, to: &out, depth: depth)
            } else {
                quote(String(describing: value), to: &out)
            }
        }
    }

    private static func text(of number: NSNumber) -> String {
        if CFGetTypeID(number) == CFBooleanGetTypeID() { return number.boolValue ? "true" : "false" }
        guard CFNumberIsFloatType(number as CFNumber) else { return number.stringValue }
        let value = number.doubleValue
        guard value.isFinite else { return "null" }
        if value == value.rounded(), abs(value) < 1e15 { return String(Int64(value)) }
        // A Float turned into a Double shows digits it never had: 0.1 becomes 0.10000000149011612.
        let isFloat = [.float32Type, .floatType].contains(CFNumberGetType(number as CFNumber))
        return isFloat ? "\(number.floatValue)" : "\(value)"
    }

    static func quote(_ string: String, to out: inout String) {
        out += "\""
        for scalar in string.unicodeScalars {
            switch scalar {
            case "\"": out += "\\\""
            case "\\": out += "\\\\"
            case "\n": out += "\\n"
            case "\r": out += "\\r"
            case "\t": out += "\\t"
            case _ where scalar.value < 0x20: out += String(format: "\\u%04x", scalar.value)
            default: out.unicodeScalars.append(scalar)
            }
        }
        out += "\""
    }

    /// JSON that is already written.
    struct Raw {
        let json: String
    }
}

/// Properties as the server takes them: an object of at most 16 KB.
struct Properties: Equatable, ExpressibleByDictionaryLiteral {
    static let none = Properties(json: "{}")
    private static let maxBytes = 16 * 1024

    let json: String

    private init(json: String) {
        self.json = json.utf8.count <= Properties.maxBytes ? json : "{\"_truncated\":true}"
    }

    init(_ properties: [String: Any]) {
        self.init(json: properties.isEmpty ? "{}" : JSON.text(properties))
    }

    /// The SDK's own properties, in the order they are written. Those without a value are left out.
    init(dictionaryLiteral pairs: (String, Any?)...) {
        self.init(json: JSON.object(pairs))
    }

    /// Properties that went through `json` before.
    init(written json: String) {
        self.init(json: json)
    }

    /// Both in one object, or only `more` if that would be too large. They must not share names.
    func adding(_ more: Properties) -> Properties {
        if self == .none { return more }
        let both = json.dropLast() + "," + more.json.dropFirst()
        return both.utf8.count <= Properties.maxBytes ? Properties(json: String(both)) : more
    }
}
