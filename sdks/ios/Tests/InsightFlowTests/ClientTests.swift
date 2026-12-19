import XCTest
@testable import InsightFlow

struct CartError: Error {
    let total: Double
}

/// The whole SDK with a network that only exists here.
final class ClientTests: XCTestCase {
    private let root = temporaryFolder()
    private var server = FakeServer()
    /// How much later than now it is.
    private var later = 0.0

    override func tearDown() {
        try? FileManager.default.removeItem(at: root)
    }

    private func launch(_ configure: (InsightFlowOptions) -> Void = { _ in }) -> Client {
        server = FakeServer()
        let server = self.server
        let clock = { [unowned self] () -> Moment in
            let now = Moment.now()
            return Moment(ms: now.ms + Int64(self.later * 1000), up: now.up + self.later)
        }
        let client = Client(root: root, post: { _ in server.post }, clock: clock)
        let options = InsightFlowOptions()
        options.captureErrors = false // the test runner has handlers of its own
        configure(options)
        client.start(projectId: "if_test", apiHost: "https://insightflow.example", options: options)
        settle(client)
        return client
    }

    /// Waits for what the client does on its queue. Returns at once when there is nothing to wait for.
    private func settle(_ client: Client) {
        for _ in 0..<20 { client.settle() }
    }

    private func open(_ client: Client) {
        client.receive(.foreground(cold: true))
        client.receive(.screen(Screen("Home")!))
        client.receive(.opened(startMs: 300))
        settle(client)
    }

    private func answer(_ client: Client, _ status: Int = 200, config: String = "{}") {
        server.answer(status, "{\"ok\":1,\"accepted\":1,\"config\":\(config)}")
        settle(client)
    }

    private func events(_ upload: Int) -> [[String: Any]] {
        server.heads[upload]["e"] as? [[String: Any]] ?? []
    }

    private func names(_ upload: Int) -> [String] {
        events(upload).compactMap { $0["n"] as? String }
    }

    /// Leaves what a process leaves that crashes some seconds ago, half a second after it started the SDK.
    private func leaveCrash(_ seconds: Double) throws -> Int64 {
        let storage = Storage(app: AppInfo.bundleId, project: "if_test", root: root)
        let launch = Moment.now().ms - Int64(seconds * 1000)
        storage.prepare()
        try Data("signal 5\ntime \(launch + 500)\nlaunch \(launch)\n".utf8).write(to: storage.path("crash.txt"))
        return launch
    }

    /// The names of the files on the device.
    private var stored: [String] {
        let files = FileManager.default.enumerator(at: root, includingPropertiesForKeys: [.isRegularFileKey])?.allObjects as? [URL] ?? []
        return files.filter { (try? $0.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true }.map { $0.lastPathComponent }
    }

    func testFirstLaunchAsksBeforeItTells() {
        let client = launch()
        open(client)
        XCTAssertEqual(server.heads.count, 1)
        XCTAssertEqual(Set(server.heads[0].keys), ["k", "t", "e"])
        answer(client)
        XCTAssertEqual(server.heads.count, 2)
        XCTAssertEqual(names(1), ["$app_open", "$pageview"], "what happened while asking is not lost")
        XCTAssertNotNil(server.heads[1]["v"])
        answer(client)

        let visitor = server.heads[1]["v"] as? String
        let again = launch()
        open(again)
        XCTAssertEqual(server.heads.count, 1)
        XCTAssertEqual(names(0), ["$app_open", "$pageview"], "the settings of the last launch are used")
        XCTAssertEqual(server.heads[0]["v"] as? String, visitor)
    }

    func testNoAnswerMeansDefaults() {
        let client = launch()
        open(client)
        server.loseConnection()
        settle(client)
        XCTAssertEqual(names(1), ["$app_open", "$pageview"])
    }

    func testUnknownKeyStops() {
        let client = launch()
        open(client)
        answer(client, 404)
        client.receive(.track(name: "x", .none))
        client.flush()
        settle(client)
        XCTAssertEqual(server.heads.count, 1)
    }

    func testNothingWithoutConsent() {
        let client = launch { $0.requireConsent = true }
        open(client)
        client.receive(.track(name: "early", .none))
        client.flush()
        settle(client)
        XCTAssertEqual(server.heads.count, 0)
        XCTAssertEqual(stored, [])

        client.setConsent(true)
        settle(client)
        answer(client)
        client.flush()
        settle(client)
        XCTAssertEqual(names(1), ["$app_open", "$pageview", "early"], "the visit starts when they agree")
    }

    func testCallsThatWaitedForConsentMakeOneVisit() {
        let client = launch { $0.requireConsent = true }
        client.receive(.track(name: "early", .none))
        open(client)
        later = 3 * 60 * 60 // the question stayed on the screen
        let asked = Moment.now().ms + 3 * 60 * 60_000
        client.receive(.track(name: "late", .none))
        client.setConsent(true)
        settle(client)
        answer(client)
        client.flush()
        settle(client)
        XCTAssertEqual(names(1), ["$app_open", "$pageview", "early", "late"])
        XCTAssertEqual(Set(events(1).compactMap { $0["s"] as? String }).count, 1)
        for event in events(1) { XCTAssertGreaterThanOrEqual(event["t"] as? Int64 ?? 0, asked) }
    }

    func testAShortWaitForConsentKeepsTheTimes() {
        let client = launch { $0.requireConsent = true }
        client.receive(.track(name: "early", .none))
        let opened = Moment.now().ms
        open(client)
        later = 10
        client.receive(.track(name: "late", .none))
        later = 20
        client.setConsent(true)
        settle(client)
        answer(client)
        client.flush()
        settle(client)
        XCTAssertEqual(names(1), ["$app_open", "$pageview", "early", "late"])
        // In steps of five seconds: the machine that runs this may be slow.
        let steps = events(1).map { (($0["t"] as? Int64 ?? 0) - opened + 2500) / 5000 }
        XCTAssertEqual(steps, [0, 0, 0, 2], "the visit began when the app was opened, and a later call keeps its time")
    }

    func testProjectCanRequireConsent() {
        let client = launch()
        open(client)
        answer(client, config: "{\"require_consent\":true}")
        XCTAssertEqual(server.heads.count, 1)
        XCTAssertEqual(stored, [])
        client.setConsent(true)
        settle(client)
        XCTAssertEqual(server.heads.count, 2)
    }

    func testRefusalIsRememberedAndDeletesTheQueue() {
        let client = launch()
        open(client)
        answer(client)
        client.receive(.track(name: "waiting", .none))
        client.setConsent(false)
        client.receive(.track(name: "late", .none))
        settle(client)
        XCTAssertEqual(stored, ["consent.json"])

        let again = launch()
        open(again)
        XCTAssertEqual(server.heads.count, 0)
        again.setConsent(true)
        settle(again)
        XCTAssertEqual(server.heads.count, 1, "they changed their mind")
    }

    func testCallsBeforeStart() {
        let server = self.server
        let client = Client(root: root) { _ in server.post }
        client.receive(.track(name: "early", .none))
        let options = InsightFlowOptions()
        options.captureErrors = false
        client.start(projectId: "if_test", apiHost: "https://insightflow.example", options: options)
        open(client)
        answer(client)
        XCTAssertEqual(names(1), ["$app_open", "$pageview", "early"])
    }

    func testInstallsOutsideTheSample() {
        let client = launch { $0.sampleRate = 0 }
        open(client)
        answer(client)
        client.flush()
        settle(client)
        XCTAssertEqual(server.heads.count, 1)
        XCTAssertFalse(stored.contains("events.log"))
    }

    func testEventsOfAnEndedProcessAreSentByTheNext() {
        let client = launch()
        open(client)
        answer(client)
        client.receive(.track(name: "last words", .none))
        settle(client) // and here the process ends, with two events on their way and one waiting

        let next = launch()
        open(next)
        XCTAssertEqual(names(0).prefix(3), ["$app_open", "$pageview", "last words"])
        XCTAssertEqual(Set((server.heads[0]["e"] as? [[String: Any]] ?? []).compactMap { $0["s"] as? String }).count, 1)
    }

    func testCrashRightAfterTheFirstStart() throws {
        let start = try leaveCrash(60)
        let client = launch { $0.captureErrors = true }
        defer { stopCatchingCrashes(client) }
        open(client)
        XCTAssertEqual(Set(server.heads[0].keys), ["k", "t", "e"], "the settings of the project come first, as always")
        answer(client)
        XCTAssertEqual(names(1), ["$app_open", "$exception"], "sent at once: the app may crash again")
        XCTAssertEqual(events(1).map { $0["t"] as? Int64 }, [start, start + 500])
        XCTAssertEqual(server.heads[1]["fs"] as? Int64, start)
        answer(client)
        XCTAssertEqual(names(2), ["$app_open", "$pageview"])
        XCTAssertEqual(Set((events(1) + events(2)).compactMap { $0["s"] as? String }).count, 1)
        XCTAssertFalse(stored.contains("crash.txt"))
    }

    func testNoCrashIsKeptWithoutConsent() throws {
        _ = try leaveCrash(60)
        let client = launch {
            $0.captureErrors = true
            $0.requireConsent = true
        }
        defer { stopCatchingCrashes(client) }
        XCTAssertEqual(stored, [])
        client.setConsent(true)
        open(client)
        answer(client)
        XCTAssertEqual(names(1), ["$app_open", "$pageview"])
    }

    /// Takes the signal handlers away.
    private func stopCatchingCrashes(_ client: Client) {
        client.setConsent(false)
        settle(client)
    }

    func testLeavingUploadsAtOnce() {
        let client = launch()
        open(client)
        answer(client)
        answer(client)
        let done = expectation(description: "uploaded")
        client.receive(.track(name: "checkout", .none))
        client.enterBackground { done.fulfill() }
        settle(client)
        XCTAssertEqual(names(2).last, "$app_background")
        answer(client)
        wait(for: [done], timeout: 1)
    }

    func testSettingsTakeEffectAtOnce() {
        var watching = Watching()
        let client = launch()
        client.onWatching { watching = $0 }
        open(client)
        answer(client)
        answer(client, config: "{\"mask_all_text\":true,\"capture_clicks\":false,\"replay_enabled\":false}")
        let done = expectation(description: "told on the main thread")
        DispatchQueue.main.async { done.fulfill() }
        wait(for: [done], timeout: 1)
        XCTAssertEqual(watching, Watching(taps: false, pictures: false, maskInputs: true, maskText: true))
    }

    func testCaughtErrors() {
        let client = launch { $0.captureErrors = true }
        defer { stopCatchingCrashes(client) }
        open(client)
        answer(client)
        client.capture(CartError(total: .nan), ["cart": 7, "message": "mine"], source: "Shop/Cart.swift:12")
        settle(client)
        answer(client)
        client.flush()
        settle(client)
        let event = events(2).last
        let facts = event?["pr"] as? [String: Any]
        XCTAssertEqual(event?["n"] as? String, "$exception")
        XCTAssertEqual(facts?["message"] as? String, "CartError: CartError(total: nan)")
        XCTAssertEqual(facts?["source"] as? String, "Shop/Cart.swift:12")
        XCTAssertEqual(facts?["fatal"] as? Bool, false)
        XCTAssertEqual(facts?["cart"] as? Int, 7)
    }
}
