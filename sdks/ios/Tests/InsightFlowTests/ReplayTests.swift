import ImageIO
import XCTest
@testable import InsightFlow

final class ReplayTests: XCTestCase {
    private let root = temporaryFolder()
    private lazy var frames = FrameStore(storage: Storage(app: "com.example.shop", project: "if_test", root: root))
    private var session = Session(at: Moment.at(0).ms)
    private let home = ScreenView(id: "view-0001", screen: Screen("Home")!, url: "app://com.example.shop/Home")
    private let cart = ScreenView(id: "view-0002", screen: Screen("Cart")!, url: "app://com.example.shop/Cart")

    override func tearDown() {
        try? FileManager.default.removeItem(at: root)
    }

    private func picture(_ gray: CGFloat, size: CGSize = CGSize(width: 393, height: 852)) -> ScreenPicture {
        let picture = ScreenPicture(size: size)!
        picture.context.setFillColor(gray: gray, alpha: 1)
        picture.context.fill(CGRect(origin: .zero, size: size))
        return picture
    }

    /// Everything that waits for its upload.
    private func recorded() -> [Frame] {
        frames.frames.flatMap { Frame.all(in: frames.data(of: $0)!) }
    }

    func testFrameFormat() {
        let frame = Replay.frame(258, events: ["{\"type\":5}", "{\"type\":4}"])
        XCTAssertEqual([UInt8](frame.prefix(4)), [0, 0, 1, 2])
        XCTAssertEqual(frame.dropFirst(4).prefix(4).reduce(0) { $0 << 8 | Int($1) }, frame.count - 8)
        XCTAssertEqual([UInt8](frame.dropFirst(8).prefix(2)), [0x1f, 0x8b], "gzip")
        XCTAssertEqual(Frame.all(in: frame)[0].events.map { $0["type"] as? Int }, [5, 4])
    }

    func testOneSnapshotPerScreenThenChanges() {
        let writer = ReplayWriter(frames: frames)
        XCTAssertGreaterThan(writer.add(picture(0.2), of: home, in: session, at: 1000), 0)
        XCTAssertEqual(writer.add(picture(0.2), of: home, in: session, at: 1500), 0, "nothing changed")
        writer.tap(x: 10, y: 20, in: session, at: 1600)
        XCTAssertGreaterThan(writer.add(picture(0.4), of: home, in: session, at: 2000), 0)
        XCTAssertGreaterThan(writer.add(picture(0.4), of: cart, in: session, at: 3000), 0, "another screen that looks the same")
        XCTAssertGreaterThan(writer.add(picture(0.4, size: CGSize(width: 852, height: 393)), of: cart, in: session, at: 4000), 0, "turned")

        let sent = recorded()
        XCTAssertEqual(sent.map { $0.number }, [0, 1, 2, 3])
        XCTAssertEqual(sent.map { $0.events.map { $0["type"] as? Int } }, [[1, 2], [5, 3], [1, 2], [1, 2]])
        let meta = sent[0].events[0]["data"] as? [String: Any]
        XCTAssertEqual(meta?["href"] as? String, home.url)
        XCTAssertEqual(meta?["width"] as? Int, 393)
        XCTAssertEqual(meta?["height"] as? Int, 852)
        let change = ((sent[1].events[1]["data"] as? [String: Any])?["at"] as? [[String: Any]])?.first
        XCTAssertEqual(change?["id"] as? Int, 5)
        XCTAssertEqual(change?["k"] as? String, "src")
        XCTAssertEqual((sent[3].events[0]["data"] as? [String: Any])?["width"] as? Int, 852)
    }

    func testThePictureInASnapshot() throws {
        _ = ReplayWriter(frames: frames).add(picture(0.5, size: CGSize(width: 1024, height: 1366)), of: home, in: session, at: 1000)
        var node = (recorded()[0].events[1]["data"] as? [String: Any])?["node"] as? [String: Any]
        // html, body, img
        for step in [0, 1, 0] { node = (node?["c"] as? [[String: Any]])?[step] }
        XCTAssertEqual(node?["id"] as? Int, 5)
        let attributes = node?["a"] as? [String: String]
        XCTAssertEqual(attributes?["style"], "display:block;width:1024px;height:1366px")
        let parts = try XCTUnwrap(attributes?["src"]).components(separatedBy: ",")
        XCTAssertEqual(parts[0], "data:image/jpeg;base64")
        let data = try XCTUnwrap(Data(base64Encoded: parts[1]))
        let image = try XCTUnwrap(CGImageSourceCreateWithData(data as CFData, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) })
        XCTAssertEqual(image.width, 480)
        XCTAssertEqual(image.height, 640)
    }

    func testNumbersGoOnAfterARestart() {
        for _ in 0..<2 {
            let writer = ReplayWriter(frames: frames)
            for i in 0..<3 { _ = writer.add(picture(CGFloat(i) / 4), of: home, in: session, at: 1000) }
            session.restarts += 1
        }
        let numbers = recorded().map { $0.number }
        XCTAssertEqual(numbers, [0, 1, 2, 65536, 65537, 65538])
        XCTAssertEqual(recorded()[3].events.map { $0["type"] as? Int }, [1, 2], "a new process starts with a snapshot")
    }

    func testTouchesWithoutAPicture() {
        let writer = ReplayWriter(frames: frames)
        writer.tap(x: 1, y: 2, in: session, at: 900)
        XCTAssertEqual(writer.flush(in: session), 0, "there is no picture yet to show it on")
        _ = writer.add(picture(0.2), of: home, in: session, at: 1000)
        writer.drag([DragPoint(x: 1, y: 2, after: 0), DragPoint(x: 3, y: 4, after: 100)], in: session, at: 1200)
        XCTAssertGreaterThan(writer.flush(in: session), 0)
        XCTAssertEqual(writer.flush(in: session), 0)
        let drag = recorded()[1].events[0]
        XCTAssertEqual(drag["type"] as? Int, 4)
        XCTAssertEqual((drag["data"] as? [String: Any])?["p"] as? [[Int]], [[1, 2, 0], [3, 4, 100]])
    }

    func testRecordingStopsAtTheLimit() {
        let settings = Settings(options: InsightFlowOptions(), project: ProjectSettings())
        XCTAssertTrue(settings.records(session))
        session.replayBytes = 8 * 1024 * 1024
        XCTAssertFalse(settings.records(session))
    }

    func testStricterSettingWins() {
        let options = InsightFlowOptions()
        options.sampleRate = 0.5
        options.maskAllInputs = false
        var project = ProjectSettings(config: ["sample_rate": 0.8, "mask_all_inputs": true, "replay_enabled": false, "require_consent": true])
        var settings = Settings(options: options, project: project)
        XCTAssertEqual(settings.sampleRate, 0.5)
        XCTAssertTrue(settings.maskInputs)
        XCTAssertFalse(settings.replay)
        XCTAssertTrue(settings.requireConsent)
        project = ProjectSettings(config: ["sample_rate": 0, "mask_all_inputs": false])
        settings = Settings(options: options, project: project)
        XCTAssertFalse(settings.tracks(.sample))
        XCTAssertFalse(settings.maskInputs)
        XCTAssertTrue(settings.replay)
    }
}
