import XCTest
@testable import InsightFlow

struct CartError: Error {
    let total: Double
}

/// The whole SDK with a network that only exists here.
final class ClientTests: XCTestCase {
    private let root = temporaryFolder()
    private var server = FakeServer()

    override func tearDown() {
        try? FileManager.default.removeItem(at: root)
    }

    private func launch(_ configure: (InsightFlowOptions) -> Void = { _ in }) -> Client {
        server = FakeServer()
        let server = self.server
        let client = Client(root: root) { _ in server.post }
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

    private func names(_ upload: Int) -> [String] {
        (server.heads[upload]["e"] as? [[String: Any]] ?? []).compactMap { $0["n"] as? String }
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
        open(client)
        answer(client)
        client.capture(CartError(total: .nan), ["cart": 7, "message": "mine"], source: "Shop/Cart.swift:12")
        settle(client)
        answer(client)
        client.flush()
        settle(client)
        let event = (server.heads[2]["e"] as? [[String: Any]])?.last
        let facts = event?["pr"] as? [String: Any]
        XCTAssertEqual(event?["n"] as? String, "$exception")
        XCTAssertEqual(facts?["message"] as? String, "CartError: CartError(total: nan)")
        XCTAssertEqual(facts?["source"] as? String, "Shop/Cart.swift:12")
        XCTAssertEqual(facts?["fatal"] as? Bool, false)
        XCTAssertEqual(facts?["cart"] as? Int, 7)
        client.setConsent(false) // takes the signal handlers away
        settle(client)
    }
}
