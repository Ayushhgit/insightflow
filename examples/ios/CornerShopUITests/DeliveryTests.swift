import XCTest

/// What the shared scenario leaves out: crashes of Swift code, links that open the app, and servers in trouble.
final class DeliveryTests: ShopTestCase {
    private var server: SmallServer!

    override func setUpWithError() throws {
        server = try SmallServer()
        // A key of its own gives each test a new visitor.
        app.launchEnvironment = ["IF_KEY": "if_\(UUID().uuidString)", "IF_HOST": server.address]
    }

    private func event(_ name: String, within seconds: TimeInterval = 30, where matches: ([String: Any]) -> Bool = { _ in true }) -> [String: Any]? {
        let end = Date(timeIntervalSinceNow: seconds)
        repeat {
            if let event = server.events.first(where: { $0["n"] as? String == name && matches(properties(of: $0)) }) { return event }
            pause(0.5)
        } while Date() < end
        XCTFail("no \(name) among \(server.events.map { $0["n"] as? String ?? "?" })")
        return nil
    }

    private func properties(of event: [String: Any]?) -> [String: Any] {
        event?["pr"] as? [String: Any] ?? [:]
    }

    func testCrashOfSwiftCode() {
        app.launchEnvironment["IF_TRAP"] = "1"
        app.launch()
        wait(for: app.buttons["open-cart"])
        app.buttons["open-cart"].tap()
        wait(for: app.buttons["break-things"])
        pause(1)
        breakThings()
        app.launch()

        let crash = event("$exception")
        XCTAssertEqual(crash?["url"] as? String, "app://dev.insightflow.cornershop/Cart")
        let facts = properties(of: crash)
        XCTAssertEqual(facts["message"] as? String, "Fatal error: Cart total is not a number")
        XCTAssertEqual(facts["fatal"] as? Bool, true)
        let source = facts["source"] as? String ?? "", stack = facts["stack"] as? String ?? ""
        XCTAssertTrue(source.hasPrefix("CornerShop/CartViewController.swift:"), source)
        XCTAssertTrue(stack.contains("CartViewController.breakThings()"), stack)
    }

    func testLinkThatStartsTheApp() throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("needs XCUIApplication.open") }
        app.open(try XCTUnwrap(URL(string: "cornershop://offers/may?utm_source=mail&utm_medium=email&token=s3cret#top")))
        let open = event("$app_open") { $0["link"] != nil }
        XCTAssertEqual(properties(of: open)["link"] as? String, "cornershop://offers/may?utm_source=mail&utm_medium=email")
        XCTAssertEqual(properties(of: open)["cold"] as? Bool, true)
        let first = event("$pageview")
        XCTAssertEqual(first?["url"] as? String, "app://dev.insightflow.cornershop/Home?utm_source=mail&utm_medium=email")
    }

    func testLinkThatOpensTheAppAgain() throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("needs XCUIDevice.system") }
        app.launch()
        wait(for: app.buttons["open-cart"])
        pause(2)
        XCUIDevice.shared.press(.home)
        pause(2)
        XCUIDevice.shared.system.open(try XCTUnwrap(URL(string: "cornershop://offers/june?utm_source=push")))
        // iOS asks before it follows a link from outside.
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Open"]
        if allow.waitForExistence(timeout: 5) { allow.tap() }
        let open = event("$app_open") { $0["cold"] as? Bool == false }
        XCTAssertEqual(properties(of: open)["link"] as? String, "cornershop://offers/june?utm_source=push")
    }

    func testNothingIsLostWhileTheServerIsDown() {
        app.launch()
        wait(for: app.buttons["open-cart"])
        _ = event("$pageview")
        server.setDown(true)
        app.buttons["open-cart"].tap()
        wait(for: app.buttons["checkout"])
        app.buttons["checkout"].tap()
        pause(1)
        app.terminate()
        server.setDown(false)
        app.launch()
        let order = event("checkout_started")
        XCTAssertEqual(properties(of: order)["total"] as? Int, 180)
        XCTAssertNotNil(event("$click") { $0["text"] as? String == "Checkout" })
        XCTAssertEqual(Set(server.events.compactMap { $0["s"] as? String }).count, 1)
        XCTAssertEqual(Set(server.events.compactMap { $0["u"] as? String }).count, server.events.count, "nothing twice")
    }
}
