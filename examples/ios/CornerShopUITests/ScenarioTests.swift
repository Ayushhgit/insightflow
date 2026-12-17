import XCTest

/// Plays the scenario of e2e/apps/README.md. What arrived at the server is checked by e2e/apps/app.spec.ts.
final class ScenarioTests: ShopTestCase {
    func testScenario() throws {
        let environment = ProcessInfo.processInfo.environment
        app.launchEnvironment = [
            "IF_KEY": try XCTUnwrap(environment["IF_KEY"], "set TEST_RUNNER_IF_KEY"),
            "IF_HOST": try XCTUnwrap(environment["IF_HOST"], "set TEST_RUNNER_IF_HOST"),
        ]
        app.launch()
        wait(for: app.cells["product-filter-coffee"])
        pause(3)

        app.cells["product-filter-coffee"].tap()
        wait(for: app.buttons["add-to-cart"])
        pause(2)
        app.buttons["add-to-cart"].tap()
        wait(for: app.staticTexts["In cart: 1"])
        pause(1.5)
        app.buttons["size-guide"].tap(withNumberOfTaps: 4, numberOfTouches: 1)
        pause(2)
        app.navigationBars.buttons.element(boundBy: 0).tap()
        wait(for: app.buttons["open-cart"])
        pause(1.5)

        app.buttons["open-cart"].tap()
        let coupon = app.textFields["coupon"]
        wait(for: coupon)
        pause(1.5)
        coupon.tap()
        pause(1)
        coupon.typeText("SECRET123\n")
        pause(1.5)
        app.buttons["checkout"].tap()
        wait(for: app.staticTexts["Order placed"])
        pause(1.5)
        app.buttons["sign-in"].tap()
        pause(1.5)

        XCUIDevice.shared.press(.home)
        pause(6)
        app.activate()
        wait(for: app.buttons["break-things"])
        pause(1.5)

        breakThings()
        app.launch()
        wait(for: app.cells["product-filter-coffee"])
        pause(2)
        XCUIDevice.shared.press(.home)
        pause(6) // time for the last upload
    }
}
