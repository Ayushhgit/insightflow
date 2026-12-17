import Foundation

/// Sends what waits in the event log and the frame store, one batch at a time, and decides when to try again.
final class Uploader {
    static let maxEvents = 100
    private static let maxEventBytes = 400 * 1024
    private static let maxFrameBytes = 512 * 1024
    private static let maxFrames = 300
    private static let longestWait: TimeInterval = 120
    private static let quotaWait: TimeInterval = 60 * 60

    /// What goes with every batch.
    struct Context {
        let key: String
        /// The `a` object, written.
        let app: String
        /// The `d` object without the visit number.
        let device: [(String, Any?)]
        /// For uploads that carry only pictures.
        let visitor: Visitor
    }

    private struct Batch {
        let events: ArraySlice<Event>
        let eventsEnd: Int
        let frames: [FrameStore.Frame]
        let body: Data
    }

    private let events: EventLog
    private let frames: FrameStore
    private let post: Post
    private let queue: DispatchQueue
    private let now: () -> Moment
    private let context: () -> Context
    private var isSending = false
    private var failures = 0
    /// No upload before this uptime.
    private var pausedUntil: TimeInterval = 0
    private var waiters: [() -> Void] = []

    /// The project's settings, from every answer.
    var onSettings: (ProjectSettings) -> Void = { _ in }
    var onUnknownKey: () -> Void = {}

    init(
        events: EventLog, frames: FrameStore, queue: DispatchQueue, now: @escaping () -> Moment = Moment.now,
        post: @escaping Post, context: @escaping () -> Context
    ) {
        self.events = events
        self.frames = frames
        self.queue = queue
        self.now = now
        self.post = post
        self.context = context
    }

    /// Whoever waits for an upload is told when tracking stops, too.
    deinit {
        finish()
    }

    /// Uploads everything there is, unless the server asked for a pause. `done` is called when there is nothing more to do.
    func flush(_ done: (() -> Void)? = nil) {
        if let done = done { waiters.append(done) }
        guard !isSending else { return }
        guard now().up >= pausedUntil, let batch = nextBatch() else { return finish() }
        isSending = true
        post(batch.body) { [weak self] reply in
            self?.queue.async { self?.handle(reply, to: batch) }
        }
    }

    /// The network is back: what was waiting for the next attempt need not wait any longer.
    func retryNow() {
        guard failures > 0 else { return }
        failures = 0
        pausedUntil = 0
        flush()
    }

    private func finish() {
        let all = waiters
        waiters = []
        all.forEach { $0() }
    }

    private func handle(_ reply: Reply, to batch: Batch) {
        isSending = false
        var answer: [String: Any]?
        var status = 0
        if case .answer(let code, let body) = reply {
            status = code
            answer = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        }
        switch status {
        case 200..<300 where answer?["ok"] != nil:
            failures = 0
            remove(batch)
            if answer?["quota"] != nil { pausedUntil = now().up + Uploader.quotaWait }
            if let config = answer?["config"] as? [String: Any] { onSettings(ProjectSettings(config: config)) }
        case 404:
            onUnknownKey()
        case 413 where !batch.frames.isEmpty:
            frames.remove(batch.frames)
        case 400..<500 where status != 429:
            remove(batch)
        default:
            // Nothing, a server in trouble, or the login page of a hotel network.
            return wait()
        }
        flush()
    }

    private func remove(_ batch: Batch) {
        events.remove(upTo: batch.eventsEnd)
        frames.remove(batch.frames)
    }

    /// 2, 4, 8 ... 120 seconds.
    private func wait() {
        failures += 1
        let delay = min(Uploader.longestWait, pow(2, Double(min(failures, 10))))
        pausedUntil = now().up + delay
        finish()
        queue.asyncAfter(deadline: .now() + delay) { [weak self] in self?.flush() }
    }

    // MARK: Batches

    private func nextBatch() -> Batch? {
        let chosen = nextEvents()
        let pictures = nextFrames(with: chosen.first?.session)
        guard !chosen.isEmpty || !pictures.isEmpty else { return nil }
        let context = self.context()
        let visitor = chosen.first?.visitor ?? context.visitor

        var head: [(String, Any?)] = [("k", context.key), ("v", visitor.id), ("fs", visitor.firstSeen), ("t", now().ms)]
        head += [("tz", TimeZone.current.identifier), ("a", JSON.Raw(json: context.app))]
        if !chosen.isEmpty {
            var device = context.device
            device.append(("vn", max(1, visitor.visits)))
            head.append(("d", JSON.Raw(json: JSON.object(device))))
        }
        head.append(("rs", pictures.first?.frame.session))
        head.append(("e", JSON.Raw(json: "[" + chosen.map { $0.json }.joined(separator: ",") + "]")))

        var body = Data((JSON.object(head) + "\n").utf8)
        for picture in pictures { body.append(picture.data) }
        return Batch(events: chosen, eventsEnd: events.departed + chosen.count, frames: pictures.map { $0.frame }, body: body)
    }

    /// The oldest events of one visit: the visitor and the visit number are told once per upload.
    private func nextEvents() -> ArraySlice<Event> {
        guard let first = events.events.first else { return [] }
        var bytes = 0
        return events.events.prefix(Uploader.maxEvents).prefix { event in
            bytes += event.json.utf8.count
            let fits = bytes <= Uploader.maxEventBytes || event == first
            return fits && event.session == first.session && event.visitor.id == first.visitor.id
        }
    }

    /// The oldest pictures of one visit. The server only takes them for a visit it knows, so its first events go first.
    private func nextFrames(with session: String?) -> [(frame: FrameStore.Frame, data: Data)] {
        guard let first = frames.frames.first?.session,
              first == session || !events.events.contains(where: { $0.session == first }) else { return [] }
        var chosen: [(frame: FrameStore.Frame, data: Data)] = []
        var bytes = 0
        var broken: [FrameStore.Frame] = []
        for frame in frames.frames.prefix(Uploader.maxFrames) where frame.session == first {
            if bytes + frame.bytes > Uploader.maxFrameBytes, !chosen.isEmpty { break }
            if let data = frames.data(of: frame) {
                chosen.append((frame, data))
                bytes += frame.bytes
            } else {
                broken.append(frame)
            }
        }
        frames.remove(broken)
        return chosen
    }
}
