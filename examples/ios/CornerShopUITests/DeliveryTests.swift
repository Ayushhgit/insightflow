import XCTest

/// What the shared scenario leaves out: crashes of Swift code, links that open the app, and servers in trouble.
final class DeliveryTests: ServerTestCase {
    override func setUpWithError() throws {
        server = try SmallServer()
        // A key of its own gives each test a new visitor.
        app.launchEnvironment = ["IF_KEY": "if_\(UUID().uuidString)", "IF_HOST": server.address]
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

    func testCrashRightAfterTheStart() {
        app.launchEnvironment["IF_CRASH_AT_LAUNCH"] = "1"
        launchAndCrash()
        app.launchEnvironment["IF_CRASH_AT_LAUNCH"] = nil
        app.launch()

        let facts = properties(of: event("$exception"))
        XCTAssertEqual(facts["message"] as? String, "Fatal error: There is no price list")
        XCTAssertEqual(facts["fatal"] as? Bool, true)
        let stack = facts["stack"] as? String ?? ""
        XCTAssertTrue(stack.contains("AppDelegate.application("), stack)
        _ = event("$pageview")
        let first = server.events.prefix(4)
        XCTAssertEqual(first.map { $0["n"] as? String }, ["$app_open", "$exception", "$app_open", "$pageview"])
        XCTAssertEqual(first.map { properties(of: $0)["cold"] as? Bool }, [true, nil, true, nil])
        XCTAssertEqual(Set(first.map { $0["s"] as? String }).count, 1, "they tried again at once: the same visit")
        let times = first.compactMap { $0["t"] as? Int64 }
        XCTAssertEqual(times, times.sorted())
        XCTAssertLessThan(times[1], times[2], "the crash has its own time")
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
        app.launch()
        wait(for: app.buttons["open-cart"])
        pause(2)
        XCUIDevice.shared.press(.home)
        pause(2)
        try follow("cornershop://offers/june?utm_source=push")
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
