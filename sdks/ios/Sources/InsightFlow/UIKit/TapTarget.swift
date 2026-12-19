#if os(iOS)
import UIKit

/// What a finger is on: the nearest view that reacts to taps, or else the deepest one. Main thread only.
struct TapTarget {
    /// "Button", "Cell", ...
    let type: String
    /// The developer's own name for it.
    let id: String?
    /// What it says. Never what was typed, and nil for what is private.
    let label: String?
    /// In the window.
    let frame: CGRect

    init(at point: CGPoint, on hit: UIView, in window: UIWindow) {
        let privateViews = UIView.privateViews(at: point, in: window)
        if let blocked = privateViews.first(where: { $0.insightFlowBlocked }) {
            type = "View"
            id = nil
            label = nil
            frame = blocked.convert(blocked.bounds, to: window)
            return
        }
        let cell = hit.nearest(TapTarget.isCell)
        if let host = hit.nearest({ $0 is UIControl || TapTarget.isInput($0) || DrawnText.isHost($0) }), DrawnText.isHost(host) {
            let drawn = privateViews.isEmpty ? DrawnText.at(point, of: window, in: host, under: hit, isRow: cell != nil) : nil
            let view = cell ?? hit
            type = cell == nil ? "View" : "Cell"
            id = cell?.accessibilityIdentifier
            // The app may have put a view of UIKit there.
            label = drawn?.text ?? (privateViews.isEmpty ? TapTarget.text(at: window.convert(point, to: hit), in: hit) : nil)
            frame = drawn?.frame ?? view.convert(view.bounds, to: window)
        } else {
            let view = hit.nearest { $0 is UIControl || TapTarget.isInput($0) || $0 === cell || TapTarget.reactsToTaps($0, in: window) } ?? hit
            type = TapTarget.type(of: view)
            id = view.accessibilityIdentifier
            label = privateViews.isEmpty ? TapTarget.label(of: view, at: window.convert(point, to: view)) : nil
            frame = view.convert(view.bounds, to: window)
        }
    }

    private static func isCell(_ view: UIView) -> Bool {
        view is UITableViewCell || view is UICollectionViewCell
    }

    private static func isInput(_ view: UIView) -> Bool {
        (view as? UITextView)?.isEditable ?? (view is UITextInput)
    }

    /// A gesture on most of the window, such as one that closes the keyboard, does not make everything in it one button.
    private static func reactsToTaps(_ view: UIView, in window: UIWindow) -> Bool {
        guard let gestures = view.gestureRecognizers, gestures.contains(where: { $0 is UITapGestureRecognizer && $0.isEnabled }) else { return false }
        return view.bounds.width * view.bounds.height < 0.5 * window.bounds.width * window.bounds.height
    }

    // MARK: Names

    private static func type(of view: UIView) -> String {
        let name = NSStringFromClass(Swift.type(of: view))
        if name.hasPrefix("WK") { return "WebView" }
        if name.contains("TabBarButton") || name.contains("TabButton") { return "Tab" }
        if isInput(view) { return "TextField" }
        if isCell(view) { return "Cell" }
        switch view {
        case is UISwitch: return "Switch"
        case is UISlider: return "Slider"
        case is UIStepper: return "Stepper"
        case is UISegmentedControl: return "SegmentedControl"
        case is UIPageControl: return "PageControl"
        case is UIImageView: return "Image"
        case is UILabel: return "Text"
        case is UIControl: return "Button"
        default: return "View"
        }
    }

    private static func label(of view: UIView, at point: CGPoint) -> String? {
        if isInput(view) { return (view as? UITextField)?.placeholder }
        if let segments = view as? UISegmentedControl { return title(of: segments, at: point) }
        // Where several things are written, only what is under the finger counts.
        let words = isCell(view) || view is UIControl ? texts(in: view).joined(separator: " ") : text(at: point, in: view)
        if let words = words, !words.isEmpty { return words }
        // Made by UIKit, the label of a view can repeat what was typed into a field in it.
        if contains(view, isInput) { return nil }
        return view.accessibilityLabel ?? (contains(view, isBackArrow) ? "Back" : nil)
    }

    /// The title of the segment under the finger. How a segmented control is built differs between versions of iOS, so
    /// this goes by its public side: segments are equally wide unless the app says otherwise.
    private static func title(of control: UISegmentedControl, at point: CGPoint) -> String? {
        let count = control.numberOfSegments
        let isEven = !control.apportionsSegmentWidthsByContent && (0..<count).allSatisfy { control.widthForSegment(at: $0) == 0 }
        guard count > 0, isEven, control.bounds.width > 0 else { return nil }
        let place = min(count - 1, max(0, Int(point.x / control.bounds.width * CGFloat(count))))
        let isMirrored = control.effectiveUserInterfaceLayoutDirection == .rightToLeft
        return control.titleForSegment(at: isMirrored ? count - 1 - place : place)
    }

    /// The texts people see in a view, in the order it has them.
    private static func texts(in view: UIView) -> [String] {
        guard isLegible(view) else { return [] }
        if let label = view as? UILabel { return [label.text ?? ""] }
        return view.subviews.flatMap(texts)
    }

    private static func text(at point: CGPoint, in view: UIView) -> String? {
        guard isLegible(view), view.bounds.contains(point) else { return nil }
        if let label = view as? UILabel { return label.text }
        for child in view.subviews.reversed() {
            if let found = text(at: view.convert(point, to: child), in: child) { return found }
        }
        return nil
    }

    private static func isLegible(_ view: UIView) -> Bool {
        !view.isHidden && view.alpha > 0.01 && view.privacy.isEmpty && !(view is UITextInput)
    }

    /// Newer versions of iOS write nothing on the button that goes back.
    private static func isBackArrow(_ view: UIView) -> Bool {
        NSStringFromClass(Swift.type(of: view)).contains("BackButton")
    }

    private static func contains(_ view: UIView, _ matches: (UIView) -> Bool) -> Bool {
        view.subviews.contains { matches($0) || contains($0, matches) }
    }
}
#endif
