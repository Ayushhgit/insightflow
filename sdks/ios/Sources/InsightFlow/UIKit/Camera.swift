#if os(iOS)
import UIKit

/// Draws what the app shows, small, and covers what is private before anything else gets to see it. Main thread only.
enum Camera {
    private static let blockColor = UIColor(red: 0.56, green: 0.58, blue: 0.62, alpha: 1)

    /// nil when there is nothing on display.
    static func picture(covers: Covers) -> ScreenPicture? {
        guard let main = Windows.main, let picture = ScreenPicture(size: main.bounds.size) else { return nil }
        UIGraphicsPushContext(picture.context)
        defer { UIGraphicsPopContext() }
        var isDrawn = false
        for window in Windows.visible {
            // Looked up on both sides of the drawing: nothing may slip through if it moves meanwhile.
            let before = covers.rects(in: window)
            let frame = window.convert(window.bounds, to: main)
            isDrawn = window.drawHierarchy(in: frame, afterScreenUpdates: false) || isDrawn
            blockColor.setFill()
            for rect in before + covers.rects(in: window) { UIRectFill(window.convert(rect, to: main)) }
        }
        return isDrawn ? picture : nil
    }
}
#endif
