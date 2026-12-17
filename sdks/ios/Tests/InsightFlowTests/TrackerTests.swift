import XCTest
@testable import InsightFlow

final class TrackerTests: XCTestCase {
    private var events: [Event] = []
    private var tracker: Tracker!

    override func setUp() {
        tracker = launch(Memory(at: Moment.at(0).ms))
    }

    private func launch(_ memory: Memory, project: ProjectSettings = ProjectSettings()) -> Tracker {
        let settings = Settings(options: InsightFlowOptions(), project: project)
        let tracker = Tracker(app: "com.example.shop", memory: memory, settings: settings) { [unowned self] in self.events.append($0) }
        tracker.begin()
        return tracker
    }

    private func open(at seconds: Double, cold: Bool = true, screen name: String? = "Home") {
        tracker.handle(.foreground(cold: cold), at: .at(seconds))
        if let name = name { show(name, at: seconds + 0.1) }
        tracker.handle(.opened(startMs: cold ? 420 : nil), at: .at(seconds + 0.3))
    }

    private func show(_ name: String, _ properties: Properties = .none, at seconds: Double) {
        tracker.handle(.screen(Screen(name, properties)!), at: .at(seconds))
    }

    private func tap(_ label: String?, x: Double = 100, at seconds: Double) {
        tracker.handle(.tap(Tap(x: x, y: 200, ex: 0.5, ey: 0.5, type: "Button", id: nil, label: label)), at: .at(seconds))
    }

    private func close(at seconds: Double) {
        tracker.handle(.background, at: .at(seconds))
    }

    private var names: [String] { events.map { $0.name } }

    private func all(_ name: String) -> [Event] { events.filter { $0.name == name } }

    // MARK: Visits

    func testLaunch() {
        tracker.handle(.window(width: 393, height: 852), at: .at(0))
        open(at: 0)
        XCTAssertEqual(names, ["$app_open", "$pageview"])
        XCTAssertEqual(events[0].properties["cold"] as? Bool, true)
        XCTAssertEqual(events[0].properties["start_ms"] as? Int, 420)
        XCTAssertEqual(events[1].url, "app://com.example.shop/Home")
        XCTAssertEqual(events[1].fields["dw"] as? Int, 393)
        XCTAssertEqual(events[1].fields["vh"] as? Int, 852)
        XCTAssertEqual(events[1].fields["nv"] as? Int, 1)
        XCTAssertEqual(Set(events.map { $0.session }).count, 1)
        XCTAssertTrue(events[0].session.hasPrefix(String(Moment.at(0).ms, radix: 36) + "-"))
        XCTAssertEqual(tracker.memory.visitor.visits, 1)
    }

    func testStartTimeCanBeTurnedOff() {
        let options = InsightFlowOptions()
        options.capturePerformance = false
        tracker.settings = Settings(options: options, project: ProjectSettings())
        open(at: 0)
        XCTAssertNil(events[0].properties["start_ms"])
    }

    func testTimeInTheBackgroundDoesNotCount() {
        open(at: 0)
        tracker.tick(at: .at(15))
        close(at: 20)
        open(at: 80, cold: false, screen: nil)
        show("Cart", at: 90)
        XCTAssertEqual(names, ["$app_open", "$pageview", "$engagement", "$engagement", "$app_background", "$app_open", "$pageleave", "$pageview"])
        XCTAssertEqual(all("$engagement").map { $0.properties["engaged_ms"] as? Int }, [15_000, 5_000])
        let leave = all("$pageleave")[0].properties
        XCTAssertEqual(leave["engaged_ms"] as? Int, 10_000)
        XCTAssertEqual(leave["total_engaged_ms"] as? Int, 30_000)
        XCTAssertEqual(all("$app_open")[1].properties["cold"] as? Bool, false)
        XCTAssertEqual(Set(events.map { $0.session }).count, 1)
    }

    func testNewSessionAfterHalfAnHourAway() {
        open(at: 0)
        close(at: 10)
        open(at: 10 + 29 * 60, cold: false, screen: nil)
        close(at: 20 + 29 * 60)
        XCTAssertEqual(Set(events.map { $0.session }).count, 1)
        events = []
        open(at: 30 + 60 * 60, cold: false, screen: nil)
        XCTAssertEqual(names, ["$app_open", "$pageview"], "every session starts with the screen on display")
        XCTAssertEqual(tracker.memory.visitor.visits, 2)
        XCTAssertNil(events[0].fields["nv"])
    }

    func testNewSessionAfterADay() {
        open(at: 0)
        let day = 24 * 60 * 60.0
        for seconds in stride(from: 15, to: day + 15, by: 15) { tracker.tick(at: .at(seconds)) }
        XCTAssertEqual(all("$app_open").count, 2)
        XCTAssertEqual(all("$pageview").count, 2)
        XCTAssertEqual(Set(events.map { $0.session }).count, 2)
    }

    func testRestartWithinHalfAnHourContinuesTheSession() {
        open(at: 0)
        tracker.tick(at: .at(15))
        tracker = launch(tracker.memory)
        open(at: 60)
        XCTAssertEqual(Set(events.map { $0.session }).count, 1)
        XCTAssertEqual(all("$pageview").count, 2, "the screen of the last process is not on display any more")
        XCTAssertEqual(tracker.memory.session?.restarts, 1)
    }

    func testResetStartsOver() {
        open(at: 0)
        tracker.handle(.identify(user: "user-42", ["plan": "pro"]), at: .at(1))
        let before = tracker.memory
        tracker.handle(.reset, at: .at(5))
        XCTAssertEqual(names.suffix(3), ["$pageleave", "$app_open", "$pageview"])
        XCTAssertNotEqual(tracker.memory.visitor.id, before.visitor.id)
        XCTAssertNotEqual(tracker.memory.session?.id, before.session?.id)
        XCTAssertNil(events.last?.fields["i"])
        XCTAssertEqual(events.last?.fields["nv"] as? Int, 1)
    }

    func testCallsWhileStartingDoNotSplitTheVisit() {
        tracker.handle(.foreground(cold: true), at: .at(0))
        tracker.handle(.reset, at: .at(0.1))
        tracker.handle(.identify(user: "user-42", .none), at: .at(0.1))
        tracker.handle(.track(name: "signed_in", .none), at: .at(0.1))
        show("Home", at: 0.2)
        tracker.handle(.opened(startMs: 300), at: .at(0.4))
        XCTAssertEqual(names, ["$app_open", "$pageview", "$identify", "signed_in"])
        XCTAssertEqual(Set(events.map { $0.session }).count, 1)
        XCTAssertEqual(Set(events.map { $0.visitor.id }).count, 1)
    }

    func testEventsInTheBackgroundDoNotProlongTheVisit() {
        open(at: 0)
        close(at: 10)
        tracker.handle(.track(name: "synced", .none), at: .at(60))
        XCTAssertEqual(names.last, "synced")
        tracker.handle(.track(name: "synced again", .none), at: .at(10 + 31 * 60))
        XCTAssertEqual(names.last, "synced", "kept for the next visit")
        open(at: 10 + 32 * 60, cold: false, screen: nil)
        XCTAssertEqual(names.suffix(3), ["$app_open", "$pageview", "synced again"])
    }

    // MARK: Screens

    func testTheSameScreenIsOneView() {
        open(at: 0)
        show("Home", at: 1)
        show("Product", ["id": "1"], at: 2)
        show("Product", ["id": "1"], at: 3)
        show("Product", ["id": "2"], at: 4)
        XCTAssertEqual(all("$pageview").map { $0.url.components(separatedBy: "/").last }, ["Home", "Product", "Product"])
        XCTAssertEqual(Set(all("$pageview").compactMap { $0.fields["p"] as? String }).count, 3)
        XCTAssertEqual(all("$pageleave").count, 2)
    }

    func testLinkThatOpensTheApp() {
        tracker.handle(.foreground(cold: true), at: .at(0))
        let link = Link(url: "https://shop.example/p/1?utm_source=mail&token=s3cret#top", referrer: "https://news.example/a?b=c")
        tracker.handle(.link(link), at: .at(0.1))
        show("Product", at: 0.2)
        tracker.handle(.opened(startMs: 300), at: .at(0.5))
        show("Cart", at: 5)
        XCTAssertEqual(events[0].properties["link"] as? String, "https://shop.example/p/1?utm_source=mail")
        XCTAssertEqual(events[1].url, "app://com.example.shop/Product?utm_source=mail")
        XCTAssertEqual(events[1].fields["r"] as? String, "https://news.example/a")
        XCTAssertEqual(all("$pageview")[1].url, "app://com.example.shop/Cart")
        XCTAssertNil(all("$pageview")[1].fields["r"])
    }

    // MARK: Taps

    func testRageTapsAreReportedOnce() {
        open(at: 0)
        for i in 0..<4 { tap("Size guide", at: 1 + 0.2 * Double(i)) }
        tracker.settleTaps(at: .at(2))
        XCTAssertEqual(all("$rageclick").count, 0, "the burst may go on")
        tracker.settleTaps(at: .at(2.7))
        XCTAssertEqual(all("$click").count, 4)
        XCTAssertEqual(all("$rageclick").count, 1)
        XCTAssertEqual(all("$rageclick")[0].properties["clicks"] as? Int, 4)
        XCTAssertEqual(all("$rageclick")[0].properties["selector"] as? String, "Button \"Size guide\"")
    }

    func testPatientTapsAreNoRage() {
        open(at: 0)
        for i in 0..<4 { tap("Next", at: 1 + 0.7 * Double(i)) }
        for i in 0..<3 { tap("Keyboard", x: 100 + 40 * Double(i), at: 10 + 0.1 * Double(i)) }
        tracker.settleTaps(at: .at(20))
        XCTAssertEqual(all("$rageclick").count, 0)
    }

    func testWhatATapSays() {
        open(at: 0)
        tap("  Mail\n ann@example.com 12345678 ", at: 1)
        XCTAssertEqual(events.last?.properties["text"] as? String, "Mail [email] [number]")
        tracker.handle(.tap(Tap(x: 1, y: 2, ex: 0, ey: 1, type: "Button", id: "pay", label: "Pay")), at: .at(3))
        XCTAssertEqual(events.last?.properties["selector"] as? String, "#pay")
        tap(nil, at: 5)
        XCTAssertEqual(events.last?.properties["selector"] as? String, "Button")
        XCTAssertNil(events.last?.properties["text"])
    }

    func testMaskAllText() {
        var project = ProjectSettings()
        project.maskAllText = true
        tracker = launch(tracker.memory, project: project)
        open(at: 0)
        tap("Ann Smith", at: 1)
        XCTAssertEqual(events.last?.properties["selector"] as? String, "Button")
        XCTAssertNil(events.last?.properties["text"])
    }

    // MARK: Errors

    func testCrashIsFiledWhereItHappened() {
        open(at: 0)
        tracker.tick(at: .at(15))
        let memory = tracker.memory // what the process had saved when it died
        events = []
        let next = Tracker(app: "com.example.shop", memory: memory, settings: tracker.settings) { [unowned self] in self.events.append($0) }
        next.recover(ErrorReport(message: "Cart total is not a number", source: "Cart.swift:4", stack: "", fatal: true), at: Moment.at(20).ms)
        XCTAssertEqual(names, ["$engagement", "$exception"])
        XCTAssertEqual(events[0].properties["engaged_ms"] as? Int, 5000)
        XCTAssertEqual(events[1].properties["fatal"] as? Bool, true)
        XCTAssertEqual(events[1].fields["p"] as? String, memory.view?.id)
        XCTAssertEqual(events[1].session, memory.session?.id)
    }

    func testCaughtErrorIsNotFatal() {
        open(at: 0)
        let report = ErrorReport(message: "offline", source: "Sync.swift:9", stack: "a\nb", properties: ["attempt": 3])
        tracker.handle(.error(report), at: .at(1))
        XCTAssertEqual(events.last?.name, "$exception")
        XCTAssertEqual(events.last?.properties["fatal"] as? Bool, false)
        XCTAssertEqual(events.last?.properties["attempt"] as? Int, 3)
    }
}
