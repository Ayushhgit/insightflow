import XCTest
@testable import InsightFlow

final class UploaderTests: XCTestCase {
    private let root = temporaryFolder()
    private let queue = DispatchQueue(label: "test")
    private let server = FakeServer()
    private var now = 0.0
    private var unknownKey = false
    private var settings: [ProjectSettings] = []
    private var events: EventLog!
    private var frames: FrameStore!
    private var uploader: Uploader!

    override func setUp() {
        let storage = Storage(app: "com.example.shop", project: "if_test", root: root)
        events = EventLog(storage: storage, now: Moment.at(0).ms)
        frames = FrameStore(storage: storage)
        uploader = Uploader(events: events, frames: frames, queue: queue, now: { [unowned self] in .at(self.now) }, post: server.post) {
            Uploader.Context(key: "if_test", app: "{\"pl\":\"ios\"}", device: [("mdl", "iPhone 13")], visitor: .sample)
        }
        uploader.onUnknownKey = { [unowned self] in self.unknownKey = true }
        uploader.onSettings = { [unowned self] in self.settings.append($0) }
    }

    override func tearDown() {
        uploader = nil
        try? FileManager.default.removeItem(at: root)
    }

    /// Waits for everything the uploader does on its queue.
    private func settle() {
        queue.sync {}
    }

    private func flush() {
        queue.sync { uploader.flush() }
        settle()
    }

    private func answer(_ status: Int = 200, _ json: String = "{\"ok\":1,\"accepted\":1,\"config\":{}}") {
        server.answer(status, json)
        settle()
    }

    private func add(_ count: Int, session: String = "mj10oyeg-1f2e3d4c5b6a", visitor: Visitor = .sample) {
        for i in 0..<count { events.append(.sample(i, session: session, visitor: visitor)) }
    }

    func testWhatAnUploadLooksLike() {
        add(2)
        flush()
        let head = server.heads[0]
        XCTAssertEqual(head["k"] as? String, "if_test")
        XCTAssertEqual(head["v"] as? String, Visitor.sample.id)
        XCTAssertEqual(head["fs"] as? Int64, Visitor.sample.firstSeen)
        XCTAssertEqual(head["t"] as? Int64, Moment.at(0).ms)
        XCTAssertNotNil(head["tz"] as? String)
        XCTAssertEqual((head["a"] as? [String: Any])?["pl"] as? String, "ios")
        XCTAssertEqual((head["d"] as? [String: Any])?["mdl"] as? String, "iPhone 13")
        XCTAssertEqual((head["d"] as? [String: Any])?["vn"] as? Int, 1)
        XCTAssertEqual((head["e"] as? [[String: Any]])?.map { $0["n"] as? String }, ["e0", "e1"])
        XCTAssertNil(head["rs"])
        XCTAssertEqual(server.bodies[0].last, 10)
    }

    func testEventsLeaveOnlyWhenTheServerHasThem() {
        add(150)
        flush()
        XCTAssertEqual((server.heads[0]["e"] as? [Any])?.count, 100)
        XCTAssertEqual(events.events.count, 150)
        add(1) // while the upload is under way
        answer()
        XCTAssertEqual((server.heads[1]["e"] as? [Any])?.count, 51, "goes on with the rest at once")
        answer()
        XCTAssertEqual(events.events.count, 0)
        XCTAssertEqual(server.bodies.count, 2)
    }

    func testWaitsLongerAfterEveryFailure() {
        add(1)
        flush()
        for (failure, delay) in [2.0, 4, 8, 16, 32, 64, 120, 120].enumerated() {
            if failure % 2 == 0 { server.loseConnection() } else { server.answer(503, "busy") }
            settle()
            now += delay - 0.5
            flush()
            XCTAssertEqual(server.bodies.count, failure + 1, "not yet")
            now += 0.6
            flush()
            XCTAssertEqual(server.bodies.count, failure + 2)
        }
        answer()
        XCTAssertEqual(events.events.count, 0)
        add(1)
        flush()
        server.loseConnection()
        settle()
        now += 2.1
        flush()
        XCTAssertEqual(server.bodies.count, 11, "a success starts the series again")
    }

    func testTheNetworkIsBack() {
        add(1)
        flush()
        server.loseConnection()
        settle()
        queue.sync { uploader.retryNow() }
        XCTAssertEqual(server.bodies.count, 2)
    }

    func testLoginPageOfAHotelIsNoAnswer() {
        add(1)
        flush()
        answer(200, "<html>Welcome to our Wi-Fi</html>")
        XCTAssertEqual(events.events.count, 1)
    }

    func testAnswersThatEndABatch() {
        add(1)
        flush()
        answer(400, "{\"error\":\"bad\"}")
        XCTAssertEqual(events.events.count, 0)
        add(1)
        flush()
        answer(429, "slow down")
        XCTAssertEqual(events.events.count, 1)
        now += 2.1
        flush()
        answer(404, "{\"error\":\"unknown key\"}")
        XCTAssertTrue(unknownKey)
    }

    func testQuota() {
        add(1)
        flush()
        answer(200, "{\"ok\":1,\"accepted\":0,\"quota\":1}")
        add(1)
        now += 3599
        flush()
        XCTAssertEqual(server.bodies.count, 1)
        now += 1
        flush()
        XCTAssertEqual(server.bodies.count, 2)
    }

    func testSettingsComeWithEveryAnswer() {
        add(1)
        flush()
        answer(200, "{\"ok\":1,\"config\":{\"mask_all_text\":true,\"replay_sample_rate\":0.5,\"new\":[1]}}")
        XCTAssertEqual(settings.last?.maskAllText, true)
        XCTAssertEqual(settings.last?.replaySampleRate, 0.5)
        XCTAssertNil(settings.last?.requireConsent)
    }

    func testOneVisitPerUpload() {
        add(2, session: "visit-0001")
        add(1, session: "visit-0002", visitor: Visitor(id: "someone-else", firstSeen: 3, visits: 4))
        flush()
        answer()
        XCTAssertEqual(server.heads.map { ($0["e"] as? [Any])?.count }, [2, 1])
        XCTAssertEqual(server.heads[1]["v"] as? String, "someone-else")
        XCTAssertEqual((server.heads[1]["d"] as? [String: Any])?["vn"] as? Int, 4)
    }

    func testPicturesFollowTheEventsOfTheirVisit() {
        add(101, session: "visit-0001")
        add(1, session: "visit-0002")
        let picture = Replay.frame(7, events: ["{\"type\":5}"])
        XCTAssertTrue(frames.add(picture, session: "visit-0002", number: 7))
        flush()
        XCTAssertNil(server.heads[0]["rs"], "the server does not know that visit yet")
        answer()
        answer()
        XCTAssertEqual(server.heads[2]["rs"] as? String, "visit-0002")
        let body = server.bodies[2]
        let sent = Frame.all(in: Data(body[(body.firstIndex(of: 10)! + 1)...]))
        XCTAssertEqual(sent.map { $0.number }, [7])
        XCTAssertEqual(sent[0].events[0]["type"] as? Int, 5)
        answer()
        XCTAssertTrue(frames.frames.isEmpty)
    }

    func testTooLargeCostsThePicturesOnly() {
        add(1, session: "visit-0001")
        XCTAssertTrue(frames.add(Data(count: 1000), session: "visit-0001", number: 0))
        flush()
        answer(413, "")
        XCTAssertTrue(frames.frames.isEmpty)
        XCTAssertEqual(events.events.count, 1)
        XCTAssertEqual(server.bodies.count, 2)
        XCTAssertNil(server.heads[1]["rs"])
    }

    func testUploadsStaySmall() {
        add(1, session: "visit-0001")
        for i in 0..<6 { XCTAssertTrue(frames.add(Data(count: 200 * 1024), session: "visit-0001", number: UInt32(i))) }
        flush()
        for _ in 0..<3 { answer() }
        XCTAssertTrue(frames.frames.isEmpty)
        XCTAssertEqual(server.bodies.count, 3)
        for body in server.bodies { XCTAssertLessThan(body.count, 1_000_000) }
    }

    func testSaysWhenItIsDone() {
        add(1)
        let done = expectation(description: "done")
        queue.sync { uploader.flush { done.fulfill() } }
        answer()
        wait(for: [done], timeout: 1)
    }
}
