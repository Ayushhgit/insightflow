import XCTest
@testable import InsightFlow

final class TrackerTests: XCTestCase {
    private var events: [Event] = []
    private var tracker: Tracker!

    override func setUp() {
        tracker = launch(Memory(at: Moment.at(0).ms), at: 0)
    }

    /// Whatever happened, a visit begins with opening the app, and nothing is dated before what came before it.
    override func tearDown() {
        for visit in Dictionary(grouping: events, by: { $0.session }).values {
            XCTAssertEqual(visit[0].name, "$app_open")
            XCTAssertGreaterThan(visit.count, 1, "a visit with nothing in it")
            XCTAssertEqual(visit.map { $0.ms }, visit.map { $0.ms }.sorted(), "\(visit.map { $0.name })")
        }
    }

    /// A new process, `seconds` being when it started the SDK. `crash` is the report the last one left.
    private func launch(_ memory: Memory, at seconds: Double, after crash: CrashReport? = nil, project: ProjectSettings = ProjectSettings()) -> Tracker {
        let settings = Settings(options: InsightFlowOptions(), project: project)
        let tracker = Tracker(app: "com.example.shop", memory: memory, settings: settings) { [unowned self] in self.events.append($0) }
        if let crash = crash { tracker.recover(crash) }
        tracker.begin(launch: Moment.at(seconds).ms)
        return tracker
    }

    /// The report of a process that had started the SDK at `launch`.
    private func crash(at seconds: Double, launch: Double, inBackground: Bool = false) -> CrashReport {
        let error = ErrorReport(message: "Cart total is not a number", source: "Cart.swift:4", stack: "", fatal: true)
        return CrashReport(error: error, ms: Moment.at(seconds).ms, launch: Moment.at(launch).ms, wasInBackground: inBackground)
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

    func testNothingComesBeforeTheOpening() {
        // The app named its screen and reported something before it started the SDK.
        show("Home", at: 0)
        tracker.handle(.track(name: "migrated", .none), at: .at(1))
        open(at: 5, screen: nil)
        XCTAssertEqual(names, ["$app_open", "$pageview", "migrated"])
        XCTAssertEqual(Set(events.map { $0.ms }), [Moment.at(5).ms])
        XCTAssertEqual(tracker.memory.session?.start, Moment.at(5).ms)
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
        tracker = launch(tracker.memory, at: 60)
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
        tracker = launch(tracker.memory, at: 0, project: project)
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
        tracker = launch(memory, at: 40, after: crash(at: 20, launch: 0))
        XCTAssertEqual(names, ["$app_open", "$pageview", "$engagement", "$engagement", "$exception"])
        XCTAssertEqual(events[3].properties["engaged_ms"] as? Int, 5000)
        XCTAssertEqual(events[4].properties["fatal"] as? Bool, true)
        XCTAssertEqual(events[4].fields["p"] as? String, memory.view?.id)
        XCTAssertEqual(events[4].ms, Moment.at(20).ms)
        XCTAssertEqual(events[4].session, memory.session?.id)
    }

    func testCrashBeforeTheFirstFrame() {
        tracker.handle(.foreground(cold: true), at: .at(0.1))
        show("Home", at: 0.2)
        tracker = launch(tracker.memory, at: 30, after: crash(at: 0.3, launch: 0))
        XCTAssertEqual(names, ["$app_open", "$engagement", "$exception"])
        XCTAssertEqual(events[0].properties["cold"] as? Bool, true)
        XCTAssertEqual(events.map { $0.ms }, [100, 300, 300].map { Moment.at(0).ms + $0 })
        open(at: 30)
        XCTAssertEqual(names.suffix(2), ["$app_open", "$pageview"])
        XCTAssertEqual(Set(events.map { $0.session }).count, 1, "they tried again: the same visit")
    }

    func testCrashBeforeAnythingWasSaved() {
        tracker = launch(Memory(at: Moment.at(10).ms), at: 60, after: crash(at: 10.2, launch: 10))
        XCTAssertEqual(names, ["$app_open", "$exception"])
        XCTAssertEqual(events.map { $0.ms }, [10_000, 10_200].map { Moment.at(0).ms + $0 })
        XCTAssertEqual(events[0].properties["cold"] as? Bool, true)
        open(at: 60)
        XCTAssertEqual(Set(events.map { $0.session }).count, 1)
        close(at: 70)

        // The next time too, but then they leave it at that for an hour.
        tracker = launch(tracker.memory, at: 80 + 3600, after: crash(at: 80.5, launch: 80))
        open(at: 80 + 3600)
        XCTAssertEqual(names.suffix(4), ["$app_open", "$exception", "$app_open", "$pageview"])
        XCTAssertEqual(Set(events.map { $0.session }).count, 2)
        XCTAssertEqual(events.suffix(4).map { $0.session == events[0].session }, [true, true, false, false])
    }

    func testCrashLongAfterTheLastVisitIsAVisitOfItsOwn() {
        open(at: 0)
        close(at: 10)
        tracker = launch(tracker.memory, at: 4 * 3600, after: crash(at: 2 * 3600 + 1, launch: 2 * 3600))
        open(at: 4 * 3600)
        XCTAssertEqual(names.suffix(4), ["$app_open", "$exception", "$app_open", "$pageview"])
        XCTAssertEqual(Set(events.map { $0.session }).count, 3)
        XCTAssertEqual(tracker.memory.visitor.visits, 3)
    }

    func testCrashThatNobodySawIsNoVisit() {
        open(at: 0)
        close(at: 10)
        tracker = launch(tracker.memory, at: 3 * 3600, after: crash(at: 2 * 3600 + 1, launch: 2 * 3600, inBackground: true))
        XCTAssertEqual(names.last, "$app_background")
        open(at: 3 * 3600)
        XCTAssertEqual(names.suffix(3), ["$app_open", "$pageview", "$exception"], "the next visit reports it")
        XCTAssertEqual(Set(events.map { $0.session }).count, 2)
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
