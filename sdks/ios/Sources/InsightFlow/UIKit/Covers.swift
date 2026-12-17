#if os(iOS)
import UIKit

/// Finds the parts of a window that a picture must not show.
///
/// Views move: what is on the glass can be a step behind the view tree, or in the middle of an animation. So each view is
/// covered where the tree says it is and where the screen last showed it.
struct Covers {
    let maskInputs: Bool
    let maskText: Bool

    /// A view's place in the window, by the view tree and on the glass.
    private struct Place {
        var tree: CGRect
        var glass: CGRect

        func insetBy(_ distance: CGFloat) -> Place {
            Place(tree: tree.insetBy(dx: distance, dy: distance), glass: glass.insetBy(dx: distance, dy: distance))
        }

        func intersection(_ other: Place) -> Place {
            Place(tree: tree.intersection(other.tree), glass: glass.intersection(other.glass))
        }

        func contains(_ other: Place) -> Bool {
            [tree, glass].allSatisfy { $0.contains(other.tree) && $0.contains(other.glass) }
        }
    }

    private struct Cover {
        let place: Place
        /// Drawn above its neighbours, whatever the order of the views.
        let isRaised: Bool
    }

    private enum Kind {
        case plain, input, editor, text
        /// Content of another process or of the web: there is no telling what is in it.
        case foreign
    }

    private static let sensitiveContent: Set<UITextContentType> = [
        .password, .newPassword, .oneTimeCode, .creditCardNumber, .emailAddress, .telephoneNumber,
    ]

    func rects(in window: UIWindow) -> [CGRect] {
        var covers: [Cover] = []
        visit(window, in: window, isOpaque: true, isRaised: false, &covers)
        // A little more than the view, for rounding and shadows.
        return covers.map { $0.place.insetBy(-2) }.flatMap { $0.tree == $0.glass ? [$0.tree] : [$0.tree, $0.glass] }
    }

    /// Goes through the views in the order they are drawn.
    private func visit(_ view: UIView, in window: UIWindow, isOpaque: Bool, isRaised: Bool, _ covers: inout [Cover]) {
        guard !view.isHidden, view.alpha > 0.01 else { return }
        let isOpaque = isOpaque && view.alpha == 1
        let isRaised = isRaised || view.layer.zPosition > 0

        if needsCover(view) {
            covers.append(Cover(place: Covers.place(of: view.layer, in: window), isRaised: isRaised))
            return
        }
        if isOpaque, !covers.isEmpty, hidesWhatIsBelow(view) {
            let hidden = Covers.solidPart(of: view, in: window)
            covers.removeAll { !$0.isRaised && hidden.contains($0.place) }
        }
        if maskText { coverText(in: view.layer, of: window, isRaised, &covers) }
        for child in view.subviews { visit(child, in: window, isOpaque: isOpaque, isRaised: isRaised, &covers) }
    }

    private func needsCover(_ view: UIView) -> Bool {
        if !view.privacy.isEmpty { return true }
        switch Covers.kind(of: view) {
        case .plain: return false
        case .text: return maskText
        case .foreign: return true
        case .input:
            let field = view as? UITextField
            if field?.isSecureTextEntry == true { return true }
            guard let input = view as? UIKeyInput, input.hasText else { return false }
            return maskInputs || maskText || Covers.isSensitive(field?.textContentType)
        case .editor:
            guard let editor = view as? UITextView, editor.hasText else { return false }
            if maskText || editor.isSecureTextEntry { return true }
            return editor.isEditable && (maskInputs || Covers.isSensitive(editor.textContentType))
        }
    }

    private static func isSensitive(_ content: UITextContentType?) -> Bool {
        content.map { sensitiveContent.contains($0) } ?? false
    }

    private func hidesWhatIsBelow(_ view: UIView) -> Bool {
        guard let color = view.backgroundColor, color.cgColor.alpha >= 1 else { return false }
        return view.mask == nil && view.layer.mask == nil
    }

    /// The part of a view that is surely on display: not cut off by a view around it, and without its round corners.
    private static func solidPart(of view: UIView, in window: UIWindow) -> Place {
        var part = place(of: view.layer, in: window).insetBy(view.layer.cornerRadius * 0.3)
        var parent = view.superview
        while let container = parent, container !== window {
            if container.clipsToBounds { part = part.intersection(place(of: container.layer, in: window)) }
            parent = container.superview
        }
        return part
    }

    /// SwiftUI draws text into layers of its own, with or without a view around them.
    private func coverText(in layer: CALayer, of window: UIWindow, _ isRaised: Bool, _ covers: inout [Cover]) {
        for part in layer.sublayers ?? [] where !part.isHidden && !(part.delegate is UIView) {
            if part is CATextLayer || NSStringFromClass(Swift.type(of: part)).contains("Drawing") {
                covers.append(Cover(place: Covers.place(of: part, in: window), isRaised: isRaised))
            } else {
                coverText(in: part, of: window, isRaised, &covers)
            }
        }
    }

    private static func place(of layer: CALayer, in window: UIWindow) -> Place {
        let tree = layer.convert(layer.bounds, to: window.layer)
        guard let shown = layer.presentation(), let glass = window.layer.presentation() else { return Place(tree: tree, glass: tree) }
        return Place(tree: tree, glass: shown.convert(shown.bounds, to: glass))
    }

    private static var kinds: [ObjectIdentifier: Kind] = [:]

    private static func kind(of view: UIView) -> Kind {
        let type: AnyClass = Swift.type(of: view)
        if let known = kinds[ObjectIdentifier(type)] { return known }
        let name = NSStringFromClass(type)
        let kind: Kind
        if view is UITextView {
            kind = .editor
        } else if view is UITextInput {
            kind = .input
        } else if view is UILabel || name.contains("DrawingView") || name.contains("TextLayoutFragment") {
            kind = .text
        } else if isWebView(view) || name.contains("RemoteView") || name.contains("SceneHostingView") {
            kind = .foreign
        } else {
            kind = .plain
        }
        kinds[ObjectIdentifier(type)] = kind
        return kind
    }

    /// Without linking WebKit into apps that do not use it.
    private static func isWebView(_ view: UIView) -> Bool {
        NSClassFromString("WKWebView").map { view.isKind(of: $0) } ?? false
    }
}
#endif
