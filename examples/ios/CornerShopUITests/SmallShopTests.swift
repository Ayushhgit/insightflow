import XCTest

/// Apps of other kinds than Corner Shop. They start the SDK with what their Info.plist says.
final class SmallShopTests: ServerTestCase {
    private func screens() -> [String?] {
        server.events.filter { $0["n"] as? String == "$pageview" }.map { $0["url"] as? String }
    }

    private func checkOpening() {
        let open = server.events.first
        XCTAssertEqual(open?["n"] as? String, "$app_open")
        XCTAssertEqual(properties(of: open)["cold"] as? Bool, true)
        XCTAssertGreaterThan(properties(of: open)["start_ms"] as? Int ?? 0, 0)
    }

    /// Only SwiftUI: the SDK starts before there is an application object.
    func testSwiftUI() throws {
        server = try SmallServer(port: 5191)
        let app = XCUIApplication(bundleIdentifier: "dev.insightflow.swiftuishop")
        app.launch()
        let coffee = app.buttons["Filter coffee"]
        wait(for: coffee)
        pause(1)
        coffee.tap()
        wait(for: app.staticTexts["₹180"])
        pause(1)
        XCUIDevice.shared.press(.home)

        XCTAssertNotNil(event("$app_background"))
        checkOpening()
        XCTAssertEqual(screens(), ["app://dev.insightflow.swiftuishop/Home", "app://dev.insightflow.swiftuishop/Product"])
        XCTAssertEqual(properties(of: event("$click"))["text"] as? String, "Filter coffee")
    }

    /// Objective-C and an app delegate, without scenes.
    func testObjectiveC() throws {
        let xcode = Bundle(for: SmallShopTests.self).object(forInfoDictionaryKey: "DTXcode") as? String ?? ""
        if Int(xcode) ?? 0 >= 2700 { throw XCTSkip("apps built with Xcode 27 need scenes") }
        server = try SmallServer(port: 5192)
        let app = XCUIApplication(bundleIdentifier: "dev.insightflow.objcshop")
        app.launch()
        let button = app.buttons["Order again"]
        wait(for: button)
        pause(1)
        button.tap()
        pause(1)
        XCUIDevice.shared.press(.home)
        XCTAssertNotNil(event("$app_background"))
        checkOpening()
        XCTAssertEqual(screens(), ["app://dev.insightflow.objcshop/Orders"])
        XCTAssertEqual(properties(of: event("$click"))["selector"] as? String, "Button \"Order again\"")
        XCTAssertEqual(properties(of: event("ordered_again"))["items"] as? Int, 1)

        try follow("objcshop://offers?utm_source=push")
        let back = event("$app_open") { $0["cold"] as? Bool == false }
        XCTAssertEqual(properties(of: back)["link"] as? String, "objcshop://offers?utm_source=push")
    }
}
