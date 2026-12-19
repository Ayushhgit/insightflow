#if os(iOS)
import UIKit

/// What SwiftUI wrote around a point.
///
/// SwiftUI has no views for its buttons and texts, and it builds its accessibility tree only while VoiceOver or a UI test
/// is running. What always exists is the list of things it drew. That list is internal, so its parts are looked up by
/// name: should Apple change them, taps in SwiftUI lose their labels and nothing else happens. Main thread only.
struct DrawnText {
    let text: String
    /// Of the text or of what it is written on, in the window.
    let frame: CGRect

    static func isHost(_ view: UIView) -> Bool {
        let name = NSStringFromClass(type(of: view))
        return name.contains("SwiftUI") && name.contains("HostingView")
    }

    /// The text at a point, or else all text on the button, card or group there. A row of a list counts as a whole.
    /// `hit` is the view inside `host` that UIKit found at the point.
    static func at(_ point: CGPoint, of window: UIWindow, in host: UIView, under hit: UIView, isRow: Bool) -> DrawnText? {
        guard let list = displayList(of: host) else { return nil }
        var search = Search(point: point, window: window, scrolls: scrollViews(around: hit, in: host))
        search.look(through: list, from: host.convert(CGPoint.zero, to: window), depth: 0)
        // Nothing that a private view covers, also when the finger is beside it.
        let hidden = UIView.privateFrames(in: window)
        let texts = search.pieces.filter { text in text.kind == .text && !hidden.contains { $0.intersects(text.frame) } }

        if !isRow, let text = texts.last(where: { $0.frame.insetBy(dx: -4, dy: -4).contains(point) }) { return DrawnText([text], text.frame) }
        let largest = 0.4 * window.bounds.size.area
        let areas = search.pieces.filter { area in
            (isRow ? area.kind == .shape : area.kind != .text) && area.frame.contains(point) && area.frame.size.area < largest
        }
        for area in areas.sorted(by: { $0.frame.size.area < $1.frame.size.area }) {
            let inside = texts.filter { area.frame.contains(CGPoint(x: $0.frame.midX, y: $0.frame.midY)) }
            if let found = DrawnText(inside, area.frame) { return found }
        }
        if isRow { return DrawnText(texts, host.convert(host.bounds, to: window)) }
        // A finger is wider than the words on a small button.
        return texts.first { $0.frame.insetBy(dx: -16, dy: -16).contains(point) }.flatMap { DrawnText([$0], $0.frame) }
    }

    /// The scroll views between a view and its host, the outermost first.
    private static func scrollViews(around view: UIView, in host: UIView) -> [UIScrollView] {
        var found: [UIScrollView] = []
        var candidate: UIView? = view
        while let current = candidate, current !== host {
            if let scroll = current as? UIScrollView { found.insert(scroll, at: 0) }
            candidate = current.superview
        }
        return found
    }

    private init?(_ pieces: [Piece], _ frame: CGRect) {
        text = pieces.compactMap { $0.string }.joined(separator: " ")
        self.frame = frame
        if text.isEmpty { return nil }
    }

    private static func displayList(of host: UIView) -> Inside? {
        let root = Inside(host)
        let base = root["_base"]
        // iOS 26 and later, iOS 18, earlier versions
        for owner in [base?["viewGraph"], base, root] {
            if let list = owner?["renderer"]?["renderer"]?["lastList"] { return list }
        }
        return nil
    }
}

/// Something SwiftUI drew.
private struct Piece {
    enum Kind {
        case text, shape, group
    }

    let kind: Kind
    let frame: CGRect
    /// Not read before it is needed.
    var content: Inside?

    var string: String? {
        (content?["text"]?["storage"]?.value as? NSAttributedString)?.string
    }
}

/// Goes through a display list, as far as it is near a point.
private struct Search {
    private static let reach: CGFloat = 120
    private static let maxItems = 1000
    private static let maxDepth = 40

    let point: CGPoint
    let window: UIWindow
    private(set) var pieces: [Piece] = []
    /// The scroll views around the finger that no part of the list has been matched with yet, the outermost first.
    private var scrolls: [UIScrollView]
    private var seen = 0

    init(point: CGPoint, window: UIWindow, scrolls: [UIScrollView]) {
        self.point = point
        self.window = window
        self.scrolls = scrolls
    }

    mutating func look(through list: Inside, from origin: CGPoint, depth: Int) {
        guard depth < Search.maxDepth else { return }
        for item in list["items"]?.children ?? [] {
            seen += 1
            guard seen <= Search.maxItems else { return }
            guard let frame = (item["frame"]?.value as? CGRect)?.offsetBy(dx: origin.x, dy: origin.y),
                  frame.insetBy(dx: -Search.reach, dy: -Search.reach).contains(point),
                  let (kind, content) = item["value"]?.enumCase else { continue }
            if kind == "content" {
                add(content["value"]?.enumCase, at: frame)
            } else if kind == "effect", let inner = content[".1"] {
                var start = frame.origin
                if content[".0"]?.enumCase?.name == "platformGroup" {
                    // What scrolls is laid out from the corner of its content, and only the scroll view knows where that
                    // is right now. Without it the texts would be found in the wrong places, so they are left out.
                    guard frame.contains(point), !scrolls.isEmpty else { continue }
                    start = scrolls.removeFirst().convert(CGPoint.zero, to: window)
                }
                pieces.append(Piece(kind: .group, frame: frame))
                look(through: inner, from: start, depth: depth + 1)
            }
        }
    }

    private mutating func add(_ drawn: (name: String, content: Inside)?, at frame: CGRect) {
        guard let drawn = drawn else { return }
        if drawn.name == "text" {
            pieces.append(Piece(kind: .text, frame: frame, content: drawn.content[".0"] ?? drawn.content))
        } else if drawn.name != "platformView" {
            pieces.append(Piece(kind: .shape, frame: frame))
        }
    }
}

/// Reads the parts of a value by name, whatever their access level.
private struct Inside {
    let value: Any

    /// Optionals are opened.
    init(_ value: Any) {
        let mirror = Mirror(reflecting: value)
        self.value = mirror.displayStyle == .optional ? mirror.children.first?.value ?? value : value
    }

    subscript(name: String) -> Inside? {
        var mirror: Mirror? = Mirror(reflecting: value)
        while let current = mirror {
            for child in current.children where child.label == name { return Inside(child.value) }
            mirror = current.superclassMirror
        }
        return nil
    }

    var children: [Inside] {
        Mirror(reflecting: value).children.map { Inside($0.value) }
    }

    /// The case of an enum and what it carries.
    var enumCase: (name: String, content: Inside)? {
        let mirror = Mirror(reflecting: value)
        guard mirror.displayStyle == .enum, let child = mirror.children.first, let name = child.label else { return nil }
        return (name, Inside(child.value))
    }
}

private extension CGSize {
    var area: CGFloat { width * height }
}
#endif
