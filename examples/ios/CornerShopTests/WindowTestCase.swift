@testable import InsightFlow
import SwiftUI
import UIKit
import XCTest

/// Tests that need real windows. They run inside Corner Shop, whose own tracking stays off without a key, and without the
/// UI automation that makes SwiftUI build its accessibility tree: this is what the SDK meets on people's phones.
class WindowTestCase: XCTestCase {
    private(set) var window: UIWindow!

    override func setUpWithError() throws {
        continueAfterFailure = true
        let end = Date(timeIntervalSinceNow: 30)
        while UIApplication.shared.applicationState != .active, Date() < end { wait(0.2) }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.first as? UIWindowScene)
        window = UIWindow(windowScene: scene)
    }

    override func tearDown() {
        window.isHidden = true
        window.rootViewController = nil
        window = nil
        wait(0.1)
    }

    func show(_ controller: UIViewController) {
        window.rootViewController = controller
        window.makeKeyAndVisible()
        wait(0.6)
    }

    func show(_ view: UIView) {
        let controller = UIViewController()
        controller.view.backgroundColor = .white
        controller.view.addSubview(view)
        show(controller)
    }

    func wait(_ seconds: TimeInterval) {
        RunLoop.main.run(until: Date(timeIntervalSinceNow: seconds))
    }

    /// The place of a view in the window.
    func frame(of view: UIView) -> CGRect {
        view.convert(view.bounds, to: window)
    }

    /// What a tap at a point is reported as.
    func target(_ point: CGPoint) throws -> TapTarget {
        TapTarget(at: point, on: try XCTUnwrap(window.hitTest(point, with: nil)), in: window)
    }
}

/// The pixels of a picture.
struct Pixels {
    static let cover = (143, 148, 158)

    private let width, height, stride: Int
    private let scale: CGFloat
    private let bytes: [UInt8]

    init(_ picture: ScreenPicture) {
        let context = picture.context
        width = context.width
        height = context.height
        stride = context.bytesPerRow
        scale = CGFloat(context.width) / CGFloat(picture.width)
        bytes = Array(UnsafeRawBufferPointer(start: context.data, count: stride * height))
    }

    /// Red, green and blue at a point of the window.
    subscript(point: CGPoint) -> (Int, Int, Int) {
        color(min(width - 1, max(0, Int(point.x * scale))), min(height - 1, max(0, Int(point.y * scale))))
    }

    func isCovered(_ point: CGPoint) -> Bool {
        let (r, g, b) = self[point], (cr, cg, cb) = Pixels.cover
        return abs(r - cr) < 12 && abs(g - cg) < 12 && abs(b - cb) < 12
    }

    /// Secrets in these tests are written in magenta. How much of that is in the picture?
    var magenta: Int {
        var count = 0
        for y in 0..<height {
            for x in 0..<width {
                let (r, g, b) = color(x, y)
                if r > 150, b > 150, g < 110 { count += 1 }
            }
        }
        return count
    }

    private func color(_ x: Int, _ y: Int) -> (Int, Int, Int) {
        let i = y * stride + x * 4
        return (Int(bytes[i + 2]), Int(bytes[i + 1]), Int(bytes[i]))
    }
}
