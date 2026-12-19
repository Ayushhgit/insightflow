#if os(iOS)
import UIKit

public extension UIView {
    /// Hides the view in pictures behind a solid block, and reports taps in it without saying what they were on.
    @objc var insightFlowMasked: Bool {
        get { privacy.contains(.masked) }
        set { if newValue { privacy.insert(.masked) } else { privacy.remove(.masked) } }
    }

    /// Like `insightFlowMasked`, and nothing inside the view is ever looked at.
    @objc var insightFlowBlocked: Bool {
        get { privacy.contains(.blocked) }
        set { if newValue { privacy.insert(.blocked) } else { privacy.remove(.blocked) } }
    }
}

extension UIView {
    private static var privacyKey: UInt8 = 0
    /// Every view with a mark, to find the ones around a finger without walking the whole window.
    private static let marked = NSHashTable<UIView>.weakObjects()

    var privacy: Privacy {
        get { Privacy(rawValue: objc_getAssociatedObject(self, &UIView.privacyKey) as? Int ?? 0) }
        set {
            objc_setAssociatedObject(self, &UIView.privacyKey, newValue.rawValue, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
            if newValue.isEmpty { UIView.marked.remove(self) } else { UIView.marked.add(self) }
        }
    }

    /// The private views at a point of a window.
    static func privateViews(at point: CGPoint, in window: UIWindow) -> [UIView] {
        marked.allObjects.filter { $0.window === window && !$0.isHidden && $0.convert($0.bounds, to: window).contains(point) }
    }

    /// Where the private views of a window are.
    static func privateFrames(in window: UIWindow) -> [CGRect] {
        marked.allObjects.filter { $0.window === window && !$0.isHidden }.map { $0.convert($0.bounds, to: window) }
    }

    /// The view itself or the nearest one around it.
    func nearest(_ matches: (UIView) -> Bool) -> UIView? {
        var candidate: UIView? = self
        while let view = candidate {
            if matches(view) { return view }
            candidate = view.superview
        }
        return nil
    }
}
#endif
