import SwiftUI

public extension View {
    /// Reports a screen whenever this view is on display. Put it on the outermost view of the screen:
    ///
    ///     CartView().insightFlowScreen("Cart")
    func insightFlowScreen(_ name: String, _ properties: [String: Any] = [:]) -> some View {
        modifier(ScreenModifier(screen: Screen(name, Properties(properties))))
    }

    /// Hides the view in pictures behind a solid block, and reports taps in it without saying what they were on.
    func insightFlowMask() -> some View {
        modifier(PrivacyModifier(privacy: .masked))
    }

    /// Like `insightFlowMask()`, and nothing inside the view is ever looked at.
    func insightFlowBlock() -> some View {
        modifier(PrivacyModifier(privacy: .blocked))
    }
}

#if os(iOS)
/// What the app asked to keep private about a view.
struct Privacy: OptionSet {
    static let masked = Privacy(rawValue: 1)
    static let blocked = Privacy(rawValue: 2)

    let rawValue: Int
}

private struct ScreenModifier: ViewModifier {
    let screen: Screen?
    @State private var id = UUID()

    func body(content: Content) -> some View {
        content
            .background(Locator(id: id, screen: screen))
            .onAppear { if let screen = screen { ScreenWatcher.shared.appeared(id, screen) } }
            .onDisappear { ScreenWatcher.shared.disappeared(id) }
    }

    /// Tells the watcher which view controller the screen is in.
    private struct Locator: UIViewRepresentable {
        let id: UUID
        let screen: Screen?

        func makeUIView(context: Context) -> UIView {
            let view = Marker()
            ScreenWatcher.shared.anchor(id, at: view)
            return view
        }

        func updateUIView(_ view: UIView, context: Context) {
            if let screen = screen { ScreenWatcher.shared.renamed(id, screen) }
        }
    }
}

private struct PrivacyModifier: ViewModifier {
    let privacy: Privacy

    func body(content: Content) -> some View {
        content.overlay(Cover(privacy: privacy).allowsHitTesting(false))
    }

    /// An empty view on top of the content: the camera and the touch watcher find it like any marked view of UIKit.
    private struct Cover: UIViewRepresentable {
        let privacy: Privacy

        func makeUIView(context: Context) -> UIView {
            Marker()
        }

        func updateUIView(_ view: UIView, context: Context) {
            view.privacy = privacy
        }
    }
}

/// Takes no touches, and VoiceOver does not see it.
private final class Marker: UIView {
    init() {
        super.init(frame: .zero)
        isUserInteractionEnabled = false
        accessibilityElementsHidden = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("not used in storyboards")
    }
}
#else
/// There are no pictures of Mac apps, and no taps: nothing to hide.
struct Privacy {
    static let masked = Privacy()
    static let blocked = Privacy()
}

private struct PrivacyModifier: ViewModifier {
    let privacy: Privacy

    func body(content: Content) -> some View {
        content
    }
}

private struct ScreenModifier: ViewModifier {
    let screen: Screen?

    func body(content: Content) -> some View {
        content.onAppear { if let screen = screen { Platform.show(screen) } }
    }
}
#endif
