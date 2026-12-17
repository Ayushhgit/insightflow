import XCTest

class ShopTestCase: XCTestCase {
    let app = XCUIApplication()
    private var crashIsExpected = false

    override func setUp() {
        continueAfterFailure = false
    }

    /// Xcode counts a crash of the app as a failure of the test. Here it is part of the plan.
    override func record(_ issue: XCTIssue) {
        if crashIsExpected, issue.compactDescription.lowercased().contains("crash") { return }
        super.record(issue)
    }

    /// Crashes the app, in the cart.
    func breakThings() {
        crashIsExpected = true
        app.buttons["break-things"].tap()
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 60), "the app should have crashed")
    }

    func wait(for element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 30), "\(element) did not appear", file: file, line: line)
    }

    /// The scenario leaves time for each screen to settle.
    func pause(_ seconds: TimeInterval) {
        RunLoop.current.run(until: Date(timeIntervalSinceNow: seconds))
    }
}
