import XCTest
@testable import InsightFlow

final class StorageTests: XCTestCase {
    private let root = temporaryFolder()
    private lazy var storage = Storage(app: "com.example.shop", project: "if_test", root: root)

    override func tearDown() {
        try? FileManager.default.removeItem(at: root)
    }

    func testNothingIsCreatedBeforeThereIsSomethingToKeep() {
        _ = EventLog(storage: storage, now: 0)
        _ = FrameStore(storage: storage)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.path))
    }

    func testEventsSurviveARestart() {
        let log = EventLog(storage: storage, now: Moment.at(0).ms)
        for i in 0..<10 { log.append(.sample(i)) }
        log.remove(upTo: 4)
        log.append(.sample(10))
        let again = EventLog(storage: storage, now: Moment.at(60).ms)
        XCTAssertEqual(again.events, log.events)
        XCTAssertEqual(again.events.count, 7)
    }

    func testNoMoreThan500Events() {
        let log = EventLog(storage: storage, now: Moment.at(0).ms)
        for i in 0..<1300 { log.append(.sample(i)) }
        XCTAssertEqual(log.events.count, 500)
        XCTAssertEqual(log.events.first, .sample(800), "the oldest go first")
        XCTAssertEqual(log.departed, 800)
        let again = EventLog(storage: storage, now: Moment.at(0).ms)
        XCTAssertEqual(again.events, log.events)
        let lines = try? String(contentsOf: storage.path("events.log"), encoding: .utf8).split(separator: "\n").count
        XCTAssertLessThanOrEqual(lines ?? .max, 600)
    }

    func testEventsOlderThanThreeDaysAreDropped() {
        let log = EventLog(storage: storage, now: Moment.at(0).ms)
        log.append(.sample(1, at: Moment.at(0).ms))
        log.append(.sample(2, at: Moment.at(3600).ms))
        let again = EventLog(storage: storage, now: Moment.at(3 * 24 * 3600 + 60).ms)
        XCTAssertEqual(again.events.map { $0.name }, ["e2"])
    }

    func testLineCutOffByAKill() throws {
        let log = EventLog(storage: storage, now: Moment.at(0).ms)
        log.append(.sample(1))
        log.append(.sample(2))
        let file = storage.path("events.log")
        let data = try Data(contentsOf: file)
        try data.dropLast(12).write(to: file)
        XCTAssertEqual(EventLog(storage: storage, now: Moment.at(0).ms).events, [.sample(1)])
    }

    func testFramesAreLimitedAndSurviveARestart() {
        let store = FrameStore(storage: storage)
        let megabyte = Data(count: 1024 * 1024)
        for i in 0..<4 { XCTAssertTrue(store.add(megabyte, session: "visit-1", number: UInt32(i))) }
        XCTAssertFalse(store.add(Data(count: 1), session: "visit-1", number: 4))
        XCTAssertTrue(store.isFull)
        let again = FrameStore(storage: storage)
        XCTAssertEqual(again.frames, store.frames)
        again.remove([again.frames[0]])
        XCTAssertFalse(again.isFull)
        XCTAssertEqual(again.frames.map { $0.number }, [1, 2, 3])
        XCTAssertEqual(again.data(of: again.frames[0])?.count, 1024 * 1024)
    }

    func testMemory() {
        guard case .missing = storage.load(Memory.self, from: "memory.json") else { return XCTFail("nothing is there yet") }
        var memory = Memory(at: 5)
        memory.session = Session(at: 7)
        memory.view = ScreenView(id: "v", screen: Screen("Home")!, url: "app://a/Home")
        storage.save(memory, as: "memory.json")
        guard case .value(let found) = storage.load(Memory.self, from: "memory.json") else { return XCTFail("it was saved") }
        XCTAssertEqual(found, memory)
        let isExcluded = try? storage.folder.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup
        XCTAssertEqual(isExcluded, true, "a restored backup must not give two phones the same visitor")
    }
}
