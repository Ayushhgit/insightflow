import XCTest

class ShopTestCase: XCTestCase {
    let app = XCUIApplication()
    private var crashIsExpected = false

    override func setUp() {
        continueAfterFailure = false
    }

    /// Xcode counts a crash of the app as a failure of the test. Here it is part of the plan.
    override func record(_ issue: XCTIssue) {
        let text = issue.compactDescription.lowercased()
        if crashIsExpected, ["crash", "failed to launch", "not running"].contains(where: { text.contains($0) }) { return }
        super.record(issue)
    }

    /// Starts the app, which does not survive that.
    func launchAndCrash() {
        crashIsExpected = true
        app.launch()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 60), "the app should have crashed")
    }

    /// Crashes the app, in the cart.
    func breakThings() {
        crashIsExpected = true
        app.buttons["break-things"].tap()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 60), "the app should have crashed")
    }

    /// Opens a link from outside the app.
    func follow(_ link: String) throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("needs XCUIDevice.system") }
        XCUIDevice.shared.system.open(try XCTUnwrap(URL(string: link)))
        // iOS asks before it leaves for another app.
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Open"]
        if allow.waitForExistence(timeout: 5) { allow.tap() }
    }

    func wait(for element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 30), "\(element) did not appear", file: file, line: line)
    }

    /// The scenario leaves time for each screen to settle.
    func pause(_ seconds: TimeInterval) {
        RunLoop.current.run(until: Date(timeIntervalSinceNow: seconds))
    }
}
