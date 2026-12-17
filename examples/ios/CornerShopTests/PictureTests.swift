@testable import InsightFlow
import SwiftUI
import UIKit
import XCTest

final class PictureTests: WindowTestCase {
    private func pixels(maskInputs: Bool = true, maskText: Bool = false) throws -> Pixels {
        Pixels(try XCTUnwrap(Camera.picture(covers: Covers(maskInputs: maskInputs, maskText: maskText))))
    }

    private func field(_ text: String, at y: CGFloat) -> UITextField {
        let field = UITextField(frame: CGRect(x: 20, y: y, width: 250, height: 40))
        field.textColor = .magenta
        field.font = .systemFont(ofSize: 24, weight: .black)
        field.text = text
        return field
    }

    private func label(_ text: String, at y: CGFloat) -> UILabel {
        let label = UILabel(frame: CGRect(x: 20, y: y, width: 250, height: 40))
        label.textColor = .magenta
        label.font = .systemFont(ofSize: 24, weight: .black)
        label.text = text
        return label
    }

    private func middle(_ view: UIView) -> CGPoint {
        CGPoint(x: frame(of: view).midX, y: frame(of: view).midY)
    }

    func testUprightAndInColour() throws {
        let top = UIView(frame: CGRect(x: 0, y: 0, width: window.bounds.width, height: 300))
        top.backgroundColor = .red
        let controller = UIViewController()
        controller.view.backgroundColor = .blue
        controller.view.addSubview(top)
        show(controller)
        let pixels = try self.pixels()
        XCTAssertGreaterThan(pixels[CGPoint(x: 50, y: 150)].0, 200)
        XCTAssertGreaterThan(pixels[CGPoint(x: 50, y: 500)].2, 200)
        XCTAssertLessThan(pixels[CGPoint(x: 50, y: 500)].0, 50)
    }

    func testInputs() throws {
        let box = UIView(frame: window.bounds)
        let typed = field("SECRET", at: 100), empty = field("", at: 160), password = field("SECRET", at: 220), plain = label("Hello", at: 280)
        password.isSecureTextEntry = true
        let editor = UITextView(frame: CGRect(x: 20, y: 340, width: 250, height: 60))
        editor.text = "SECRET"
        editor.textColor = .magenta
        let email = field("ann@example.com", at: 420)
        email.textContentType = .emailAddress
        for view in [typed, empty, password, plain, editor, email] { box.addSubview(view) }
        show(view: box)

        var pixels = try self.pixels()
        for view in [typed, password, editor, email] { XCTAssertTrue(pixels.isCovered(middle(view)), "\(view)") }
        for view in [empty, plain] { XCTAssertFalse(pixels.isCovered(middle(view)), "\(view)") }
        XCTAssertGreaterThan(pixels.magenta, 0, "the label is still there")

        pixels = try self.pixels(maskInputs: false)
        XCTAssertFalse(pixels.isCovered(middle(typed)))
        for view in [password, email] { XCTAssertTrue(pixels.isCovered(middle(view)), "covered whatever the settings are") }
        XCTAssertEqual(try self.pixels(maskText: true).magenta, 0)
    }

    func testMarkedViews() throws {
        let box = UIView(frame: window.bounds)
        let masked = label("SECRET", at: 100), blocked = UIView(frame: CGRect(x: 20, y: 160, width: 300, height: 100))
        masked.insightFlowMasked = true
        blocked.addSubview(label("SECRET", at: 10))
        blocked.insightFlowBlocked = true
        box.addSubview(masked)
        box.addSubview(blocked)
        show(view: box)
        XCTAssertEqual(try pixels().magenta, 0)
        masked.insightFlowMasked = false
        XCTAssertGreaterThan(try pixels().magenta, 0)
    }

    func testViewsOnTheMove() throws {
        let scroll = UIScrollView(frame: window.bounds)
        scroll.contentSize = CGSize(width: 300, height: 3000)
        for i in 0..<30 { scroll.addSubview(field("SECRET", at: CGFloat(i) * 100)) }
        show(view: scroll)
        scroll.setContentOffset(CGPoint(x: 0, y: 1500), animated: true)
        for _ in 0..<8 {
            wait(0.05)
            XCTAssertEqual(try pixels().magenta, 0, "while it scrolls")
        }
        wait(0.5)
        let moving = scroll.subviews.compactMap { $0 as? UITextField }
        UIView.animate(withDuration: 1) { moving.forEach { $0.transform = CGAffineTransform(translationX: 100, y: 45) } }
        for _ in 0..<8 {
            wait(0.1)
            XCTAssertEqual(try pixels().magenta, 0, "in the middle of an animation")
        }
    }

    func testWhatASheetHidesNeedsNoCover() throws {
        let box = UIView(frame: window.bounds)
        box.addSubview(field("SECRET", at: 400))
        show(view: box)
        XCTAssertTrue(try pixels().isCovered(CGPoint(x: 100, y: 420)))
        let sheet = UIViewController()
        sheet.view.backgroundColor = .white
        window.rootViewController?.present(sheet, animated: false)
        wait(0.8)
        let pixels = try self.pixels()
        XCTAssertFalse(pixels.isCovered(CGPoint(x: 100, y: 420)))
        XCTAssertGreaterThan(pixels[CGPoint(x: 100, y: 420)].0, 240)
    }

    func testAlertsAreInThePicture() throws {
        show(view: UIView(frame: window.bounds))
        let before = try self.pixels()[CGPoint(x: 5, y: 400)].0
        window.rootViewController?.present(UIAlertController(title: "Sold out", message: "Try the chai", preferredStyle: .alert), animated: false)
        wait(0.8)
        XCTAssertLessThan(try pixels()[CGPoint(x: 5, y: 400)].0, before - 20, "an alert darkens what is behind it")
    }

    private struct Form: View {
        @State var name = "SECRET"
        @State var password = "SECRET"
        @State var notes = "SECRET"
        var isPrivate = true

        var body: some View {
            VStack(spacing: 20) {
                TextField("Name", text: $name)
                SecureField("Password", text: $password)
                TextEditor(text: $notes).frame(height: 60)
                if isPrivate {
                    Text("SECRET").insightFlowMask()
                    HStack { Text("SECRET"); Text("SECRET") }.insightFlowBlock()
                    Button("SECRET") {}.insightFlowMask()
                } else {
                    Text("SECRET")
                }
            }
            .font(.system(size: 24, weight: .black))
            .foregroundColor(Color(UIColor.magenta))
            .accentColor(Color(UIColor.magenta))
            .padding()
        }
    }

    func testSwiftUI() throws {
        show(UIHostingController(rootView: Form()))
        XCTAssertEqual(try pixels().magenta, 0)
        show(UIHostingController(rootView: Form(isPrivate: false)))
        XCTAssertGreaterThan(try pixels().magenta, 0)
        XCTAssertEqual(try pixels(maskText: true).magenta, 0)
    }

    func testPicturesAreCheap() throws {
        show(UIHostingController(rootView: Form()))
        _ = try pixels()
        let start = Date()
        for _ in 0..<10 { _ = Camera.picture(covers: Covers(maskInputs: true, maskText: false)) }
        print("InsightFlow: a picture takes \(Int(Date().timeIntervalSince(start) * 100)) ms on this machine")
    }
}
