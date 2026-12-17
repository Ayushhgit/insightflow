/// Turns pictures and touches into frames for the next upload.
final class ReplayWriter {
    /// A visit is recorded up to here.
    static let maxBytes = 8 * 1024 * 1024

    /// What the last snapshot showed. Anything else needs a snapshot of its own.
    private struct Scene: Equatable {
        let session: String
        let view: String
        let width, height: Int
    }

    private let frames: FrameStore
    private var scene: Scene?
    private var lastPicture: UInt?
    private var touches: [String] = []
    private var numbered = (session: "", next: UInt32(0))

    init(frames: FrameStore) {
        self.frames = frames
    }

    /// Records a picture of the screen on display unless it looks like the one before. Returns the size of what it wrote.
    func add(_ picture: ScreenPicture, of view: ScreenView, in session: Session, at ms: Int64) -> Int {
        let shown = Scene(session: session.id, view: view.id, width: picture.width, height: picture.height)
        let checksum = picture.checksum
        if shown == scene, checksum == lastPicture { return 0 }
        guard !frames.isFull, let image = picture.encoded() else { return 0 }
        var events = takeTouches(of: session)
        if shown == scene {
            events.append(Replay.swap(image: image, ms: ms))
        } else {
            events += Replay.snapshot(url: view.url, width: picture.width, height: picture.height, image: image, ms: ms)
        }
        let written = write(events, in: session)
        // When the frame is lost, the next picture must not build on it.
        scene = written > 0 ? shown : nil
        lastPicture = checksum
        return written
    }

    func tap(x: Int, y: Int, in session: Session, at ms: Int64) {
        touch(Replay.tap(x: x, y: y, ms: ms), in: session)
    }

    func drag(_ points: [DragPoint], in session: Session, at ms: Int64) {
        if points.count > 1 { touch(Replay.drag(points, ms: ms), in: session) }
    }

    private func touch(_ event: String, in session: Session) {
        if scene?.session == session.id, touches.count < 500 { touches.append(event) }
    }

    /// Writes touches that no picture followed. Before an upload, so that they are not a picture late.
    func flush(in session: Session) -> Int {
        let events = takeTouches(of: session)
        return events.isEmpty ? 0 : write(events, in: session)
    }

    func forget() {
        scene = nil
        lastPicture = nil
        touches = []
    }

    private func takeTouches(of session: Session) -> [String] {
        defer { touches = [] }
        return scene?.session == session.id ? touches : []
    }

    private func write(_ events: [String], in session: Session) -> Int {
        // The dashboard drops numbers it has seen, so a restart of the app within the visit continues further up.
        if numbered.session != session.id { numbered = (session.id, UInt32(truncatingIfNeeded: session.restarts) << 16 & 0x7fff_ffff) }
        let frame = Replay.frame(numbered.next, events: events)
        guard frames.add(frame, session: session.id, number: numbered.next) else { return 0 }
        numbered.next += 1
        return frame.count
    }
}
