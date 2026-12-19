import XCTest

/// Plays the Corner Shop scenario (../README.md) from the outside, the way a person would use the app. It belongs to no app:
/// it opens whatever has the bundle id. Things are found by their id or, where a framework gives them none, by their text.
final class ScenarioTests: XCTestCase {
    private let environment = ProcessInfo.processInfo.environment
    private lazy var app = XCUIApplication(bundleIdentifier: environment["BUNDLE_ID"] ?? "dev.insightflow.cornershop")
    private var pictures = 0
    private var breaking = false

    override func setUp() {
        continueAfterFailure = false
    }

    /// Xcode counts a crash of the app as a failure of the test. Here it is part of the plan.
    override func record(_ issue: XCTIssue) {
        if breaking, issue.compactDescription.lowercased().contains("crash") { return }
        super.record(issue)
    }

    func testScenario() {
        // Apps that read their project key at launch (the native iOS example) get it from here.
        for name in ["IF_KEY", "IF_HOST"] {
            if let value = environment[name], !value.isEmpty { app.launchEnvironment[name] = value }
        }
        app.launch()
        find("product-filter-coffee", "Filter coffee", seconds: 120)
        pause(3)
        picture("home")
        tap("product-filter-coffee", "Filter coffee")
        find("add-to-cart", "Add to cart")
        pause(2)
        tap("add-to-cart", "Add to cart")
        tap("size-guide", "Size guide", times: 4)
        pause(1)
        goBack()
        find("open-cart", "Cart")
        pause(1.5)

        tap("open-cart", "Cart")
        tap("coupon", "Coupon code")
        app.typeText("SECRET123")
        pause(1.2)
        picture("typed")
        closeKeyboard()
        tap("checkout", "Checkout")
        tap("sign-in", "Sign in")

        XCUIDevice.shared.press(.home)
        pause(6)
        app.activate()
        find("break-things", "Break things")
        pause(1.5)
        breaking = true
        tap("break-things", "Break things")
        // Web pages and some frameworks carry on after an uncaught error.
        if !app.wait(for: .notRunning, timeout: 5) { app.terminate() }
        pause(1)

        app.launch()
        find("product-filter-coffee", "Filter coffee", seconds: 60)
        pause(3.5)
        picture("second-start")
        XCUIDevice.shared.press(.home)
        pause(6) // time for the last upload
    }

    @discardableResult
    private func find(_ id: String, _ text: String, seconds: TimeInterval = 30) -> XCUIElement {
        let everything = app.descendants(matching: .any)
        let withId = everything.matching(identifier: id).firstMatch
        // A row reads "Filter coffee, ₹180" or similar.
        let withText = everything.matching(
            NSPredicate(format: "label == %@ OR placeholderValue == %@ OR (label BEGINSWITH %@ AND label CONTAINS '₹')", text, text, text)
        ).firstMatch
        let end = Date(timeIntervalSinceNow: seconds)
        repeat {
            if withId.exists { return withId }
            if withText.exists { return withText }
            pause(0.5)
        } while Date() < end
        picture("missing-\(id)")
        XCTFail("\"\(text)\" (\(id)) is not on the screen: \(app.debugDescription)")
        return withId
    }

    private func tap(_ id: String, _ text: String, times: Int = 1) {
        let element = find(id, text)
        if times > 1 && app.webViews.count > 0 {
            // Web views turn one gesture of four taps into fewer clicks; pairs of taps arrive one by one.
            for _ in 0..<(times / 2) { element.tap(withNumberOfTaps: 2, numberOfTouches: 1) }
            if times % 2 == 1 { element.tap() }
        } else if times > 1 && environment["TAPS"] == "one-by-one" {
            // React Native merges taps that come faster than a finger can, as one gesture of several taps does.
            let point = element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            for _ in 0..<times { point.tap() }
        } else if times > 1 {
            // Flutter sees every tap of one gesture.
            element.tap(withNumberOfTaps: times, numberOfTouches: 1)
        } else if element.isHittable {
            element.tap()
        } else {
            element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
        pause(1.5)
        picture(id)
    }

    private func goBack() {
        let inBar = app.navigationBars.buttons.firstMatch
        if inBar.exists {
            inBar.tap()
        } else {
            app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'back'")).firstMatch.tap()
        }
    }

    private func closeKeyboard() {
        app.typeText("\n")
        pause(1)
        // A field of a web page keeps the keyboard until something else is touched.
        if app.keyboards.firstMatch.exists { app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.12)).tap() }
        pause(1)
    }

    private func picture(_ name: String) {
        guard let folder = environment["PICTURES"] else { return }
        pictures += 1
        let file = URL(fileURLWithPath: folder).appendingPathComponent(String(format: "%02d-%@.png", pictures, name))
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: file)
    }

    private func pause(_ seconds: TimeInterval) {
        RunLoop.current.run(until: Date(timeIntervalSinceNow: seconds))
    }
}
