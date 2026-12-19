import Foundation

/// Connects the parts: decides whether tracking may run, feeds the tracker and schedules uploads. Everything it owns is
/// used on one serial queue, so that nothing here ever holds up the app.
final class Client {
    static let shared = Client()

    private static let settingsLife: Int64 = 24 * 60 * 60_000
    private static let tickInterval = 15.0
    private static let maxHeld = 500
    private static let shortWait: Int64 = 60_000
    private static let consentFile = "consent.json"

    private enum Phase {
        /// `start` was not called yet.
        case idle
        /// A first launch, or one after a long time: the project's settings are on their way.
        case asking
        /// Nothing may be stored or sent before `setConsent(true)`.
        case needsConsent
        /// The phone was not unlocked since it was switched on, so the visitor's id cannot be read. The next time the app
        /// comes to the foreground it can.
        case locked
        case running
        /// Consent refused, not in the sample, or an unknown key.
        case off
    }

    private struct CachedSettings: Codable {
        let asked: Int64
        let project: ProjectSettings
    }

    private struct Consent: Codable {
        let granted: Bool
    }

    /// The parts that exist while tracking runs.
    private struct Running {
        let tracker: Tracker
        let events: EventLog
        let frames: FrameStore
        let uploader: Uploader
        let replay: ReplayWriter
    }

    private let queue = DispatchQueue(label: "dev.insightflow", qos: .utility)
    private let makePost: (URL) -> Post
    private let root: URL?
    private let clock: () -> Moment
    private let startLock = NSLock()
    private var isStarted = false

    private var phase = Phase.idle
    private var options = InsightFlowOptions()
    private var project = ProjectSettings()
    private var projectSaved: Int64 = 0
    private var key = ""
    private var launch: Int64 = 0
    private var post: Post?
    private var storage: Storage?
    private var consent: Bool?
    private var running: Running?
    private var held: [(signal: Signal, at: Moment)] = []
    private var timer: DispatchSourceTimer?
    private var device = DeviceInfo()

    /// What the user interface shows, whatever the phase: a visit that begins when consent is given starts from here.
    /// `foreground`: since when the app is in front; nil in the background.
    private var foreground: Moment?
    private var screen: Screen?
    private var window: Signal?
    /// Something happened on the screen that was not kept.
    private var isBehind = false

    private var watching = Watching()
    private var tellWatchers: (Watching) -> Void = { _ in }

    /// The parameters are for tests.
    init(root: URL? = nil, post: @escaping (URL) -> Post = HTTP.post(to:), clock: @escaping () -> Moment = Moment.now) {
        self.root = root
        self.clock = clock
        makePost = post
    }

    // MARK: Calls from any thread

    func start(projectId: String, apiHost: String, options: InsightFlowOptions) {
        guard let host = HTTP.host(apiHost), !projectId.isEmpty else {
            NSLog("InsightFlow: not started, because the project key or the address of the server is missing")
            return
        }
        guard isFirstStart() else { return }
        let copy = options.frozen()
        let storage = Storage(app: AppInfo.bundleId, project: projectId, root: root)
        let now = clock().ms
        if copy.captureErrors {
            // Not on the queue: the next line of the app can be the one that crashes.
            let consent = CrashReporter.Consent.unread(storage.path(Client.consentFile), isNeeded: copy.requireConsent)
            CrashReporter.install(in: storage, launch: now, consent: consent) { [weak self] in self?.settle() }
        }
        queue.async { [self] in
            self.options = copy
            self.storage = storage
            launch = now
            key = projectId
            post = makePost(host)
            device.merge(.system())
            if let early = consent { keep(consent: early) }
            prepare()
        }
        Platform.watch(self, options: copy)
    }

    private func isFirstStart() -> Bool {
        startLock.lock()
        defer {
            isStarted = true
            startLock.unlock()
        }
        return !isStarted
    }

    func receive(_ signal: Signal) {
        let now = clock()
        queue.async { self.take(signal, at: now) }
    }

    func capture(_ error: Error, _ properties: [String: Any], source: String) {
        let addresses = Thread.callStackReturnAddresses.map { $0.uintValue }
        let message = ErrorReport.message(of: error)
        let own = Properties(properties.filter { !ErrorReport.reservedNames.contains($0.key) })
        let now = clock()
        queue.async {
            CrashReporter.noteImages()
            let frames = StackTrace.withoutSDK(StackTrace.frames(addresses))
            let report = ErrorReport(
                message: message, source: source.isEmpty ? StackTrace.origin(of: frames) ?? "" : source,
                stack: StackTrace.describe(frames), properties: own
            )
            self.take(.error(report), at: now)
        }
    }

    func setConsent(_ granted: Bool) {
        queue.async { [self] in
            consent = granted
            guard phase != .idle else { return }
            if granted {
                keep(consent: true)
                if phase == .needsConsent || phase == .off { prepare() }
            } else {
                stop(.off)
                storage?.removeAll()
                keep(consent: false)
            }
        }
    }

    func flush() {
        queue.async { self.upload() }
    }

    /// `tell` is called on the main thread with what the watchers of the user interface should do, whenever that changes.
    func onWatching(_ tell: @escaping (Watching) -> Void) {
        queue.async { [self] in
            tellWatchers = tell
            let current = watching
            DispatchQueue.main.async { tell(current) }
        }
    }

    /// The app leaves the foreground: `done` is called when everything is uploaded, or cannot be for now.
    func enterBackground(_ done: @escaping () -> Void = {}) {
        let now = clock()
        queue.async {
            self.take(.background, at: now)
            self.upload(done)
        }
    }

    /// Waits until everything that was said so far is on the disk, but not long. For a process about to end.
    func settle() {
        let done = DispatchSemaphore(value: 0)
        queue.async(qos: .userInitiated) { done.signal() }
        _ = done.wait(timeout: .now() + 0.2)
    }

    func update(_ device: DeviceInfo) {
        queue.async { self.device.merge(device) }
    }

    func networkIsBack() {
        queue.async { self.running?.uploader.retryNow() }
    }

    func picture(_ picture: ScreenPicture) {
        let now = clock()
        queue.async { self.record(picture, at: now) }
    }

    func drag(_ points: [DragPoint], from start: Int64) {
        queue.async { [self] in
            guard let running = running, let session = recorded(running) else { return }
            running.replay.drag(points, in: session, at: start)
        }
    }

    // MARK: Starting and stopping

    /// Finds out whether tracking may run. At launch, and again when consent is given.
    private func prepare() {
        guard let storage = storage, let post = post else { return }
        if consent == nil {
            switch storage.load(Consent.self, from: Client.consentFile) {
            case .value(let answer): consent = answer.granted
            case .missing: break
            case .locked: return enter(.locked)
            }
        }
        if consent == false { return enter(.off) }
        if options.requireConsent, consent != true { return enter(.needsConsent) }
        if isBehind { catchUp() }

        var cached: CachedSettings?
        if case .value(let found) = storage.load(CachedSettings.self, from: "settings.json") { cached = found }
        project = cached?.project ?? ProjectSettings()
        updateCrashReporter()
        let now = clock().ms
        if let cached = cached, abs(now - cached.asked) < Client.settingsLife { return run() }

        enter(.asking)
        // Asks without saying anything about the visitor: the answer may be that they have to agree first.
        post(Data((JSON.object([("k", key), ("t", now), ("e", JSON.Raw(json: "[]"))]) + "\n").utf8)) { [weak self] reply in
            self?.queue.async { self?.answer(reply) }
        }
    }

    private func answer(_ reply: Reply) {
        guard phase == .asking else { return }
        if case .answer(let status, let body) = reply {
            if status == 404 { return unknownKey() }
            let answer = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
            if let config = answer?["config"] as? [String: Any] {
                project = ProjectSettings(config: config)
                // Not stored if it says that consent is needed: then nothing may be.
                if !settings.requireConsent || consent == true { save(project) }
            }
        }
        run()
    }

    private var settings: Settings { Settings(options: options, project: project) }

    private func run() {
        guard let storage = storage, let post = post else { return }
        let settings = self.settings
        if settings.requireConsent, consent != true { return enter(.needsConsent) }

        let now = clock()
        let crash = CrashReporter.report(in: storage)
        let memory: Memory
        switch storage.load(Memory.self, from: "memory.json") {
        case .value(let found): memory = found
        case .missing: memory = Memory(at: min(now.ms, crash?.launch ?? now.ms))
        case .locked: return enter(.locked)
        }
        guard settings.tracks(memory.visitor) else {
            storage.save(memory, as: "memory.json") // the same answer next time
            log("this install is not in the sample")
            return stop(.off)
        }

        let events = EventLog(storage: storage, now: now.ms)
        let frames = FrameStore(storage: storage)
        let tracker = Tracker(app: AppInfo.bundleId, memory: memory, settings: settings) { [weak self] event in
            self?.log("event \(event.json)")
            events.append(event)
            if events.events.count == Uploader.maxEvents { self?.flush() }
        }
        let app = AppInfo.json, key = self.key
        let uploader = Uploader(events: events, frames: frames, queue: queue, now: clock, post: post) { [unowned self, unowned tracker] in
            Uploader.Context(key: key, app: app, device: self.device.fields, visitor: tracker.memory.visitor)
        }
        uploader.onSettings = { [weak self] in self?.apply($0) }
        uploader.onUnknownKey = { [weak self] in self?.unknownKey() }
        running = Running(tracker: tracker, events: events, frames: frames, uploader: uploader, replay: ReplayWriter(frames: frames))

        if let crash = crash {
            if settings.errors { tracker.recover(crash) }
            CrashReporter.removeReport(in: storage)
        }
        tracker.begin(launch: launch)
        save(tracker.memory)
        updateCrashReporter()

        enter(.running)
        // An app that crashes at every start may not live long enough to send the report later.
        if crash != nil { upload() }
        let calls = held
        held = []
        for call in calls { take(call.signal, at: call.at) }
    }

    /// While tracking may not run, only the app's own calls are kept. The visit then begins with what is on display: when
    /// the app came to the front if that was a moment ago, and now after a long wait. A question about consent can stay
    /// on the screen for hours, and that is no time with the app. Calls from before the visit join it at its beginning.
    private func catchUp() {
        isBehind = false
        let now = clock()
        let begin = foreground.map { now.ms - $0.ms < Client.shortWait ? $0 : now } ?? now
        let shown = [window, screen.map { Signal.screen($0) }].compactMap { $0 }
        var signals = shown.map { (signal: $0, at: begin) } + held.map { (signal: $0.signal, at: $0.at.ms < begin.ms ? begin : $0.at) }
        if foreground != nil { signals += [(signal: Signal.foreground(cold: true), at: begin), (signal: Signal.opened(startMs: nil), at: begin)] }
        held = signals
    }

    private func enter(_ next: Phase) {
        phase = next
        if next != .asking, next != .running {
            isBehind = true
            held.removeAll { next == .off || !$0.signal.isCall }
        }
        if next == .needsConsent || next == .off {
            CrashReporter.uninstall()
            if let storage = storage { CrashReporter.removeReport(in: storage) }
        }
        log("\(next)")
        updateWatching()
    }

    private func stop(_ next: Phase) {
        setTimer(on: false)
        running?.events.removeAll()
        running?.frames.removeAll()
        running = nil
        enter(next)
    }

    private func unknownKey() {
        NSLog("InsightFlow: the server does not know this project key; nothing is tracked")
        stop(.off)
    }

    /// Settings come with every upload and take effect at once.
    private func apply(_ next: ProjectSettings) {
        guard let running = running else { return }
        let before = settings
        // They rarely change: once an hour is enough to keep the copy on the disk fresh.
        if next != project || clock().ms - projectSaved > 60 * 60_000 { save(next) }
        project = next
        let settings = self.settings
        if settings.requireConsent, consent != true {
            stop(.needsConsent)
            storage?.removeAll()
            return
        }
        guard settings != before else { return }
        guard settings.tracks(running.tracker.memory.visitor) else { return stop(.off) }
        running.tracker.settings = settings
        if !settings.replay {
            running.frames.removeAll()
            running.replay.forget()
        }
        updateCrashReporter()
        updateWatching()
    }

    /// Once it is known that crashes may be kept, and whether the project wants them.
    private func updateCrashReporter() {
        guard settings.errors, let storage = storage else { return CrashReporter.uninstall() }
        CrashReporter.install(in: storage, launch: launch, consent: .given) { [weak self] in self?.settle() }
    }

    private func keep(consent: Bool) {
        storage?.save(Consent(granted: consent), as: Client.consentFile)
    }

    private func save(_ project: ProjectSettings) {
        projectSaved = clock().ms
        storage?.save(CachedSettings(asked: projectSaved, project: project), as: "settings.json")
    }

    private func save(_ memory: Memory) {
        storage?.save(memory, as: "memory.json")
    }

    // MARK: Signals

    private func take(_ signal: Signal, at now: Moment) {
        remember(signal, at: now)
        switch phase {
        case .running:
            handle(signal, at: now)
        case .locked where foreground != nil:
            prepare()
        case .idle, .asking:
            if held.count < Client.maxHeld { held.append((signal, now)) }
        case .needsConsent, .locked:
            if signal.isCall, held.count < Client.maxHeld { held.append((signal, now)) }
        case .off:
            break
        }
    }

    private func remember(_ signal: Signal, at now: Moment) {
        switch signal {
        case .foreground: foreground = now
        case .background: foreground = nil
        case .screen(let screen): self.screen = screen
        case .window: window = signal
        default: break
        }
    }

    private func handle(_ signal: Signal, at now: Moment) {
        guard let running = running else { return }
        let tracker = running.tracker
        if case .tap(let tap) = signal, let session = recorded(running) {
            running.replay.tap(x: wholeNumber(tap.x), y: wholeNumber(tap.y), in: session, at: now.ms)
        }
        tracker.handle(signal, at: now)
        switch signal {
        case .foreground:
            save(tracker.memory)
            setTimer(on: true)
        case .background:
            save(tracker.memory)
            setTimer(on: false)
        case .opened:
            save(tracker.memory)
            upload()
        case .screen, .identify:
            save(tracker.memory)
        case .reset:
            save(tracker.memory)
            if !tracker.settings.tracks(tracker.memory.visitor) { stop(.off) }
        case .tap:
            let wait = TapBurst.window + 0.05
            queue.asyncAfter(deadline: .now() + wait) { [weak self] in self?.settleTaps() }
        default:
            break
        }
        updateWatching()
    }

    private func settleTaps() {
        running?.tracker.settleTaps(at: clock())
    }

    private func setTimer(on: Bool) {
        timer?.cancel()
        timer = nil
        guard on else { return }
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + Client.tickInterval, repeating: Client.tickInterval, leeway: .milliseconds(500))
        timer.setEventHandler { [weak self] in self?.tick() }
        timer.resume()
        self.timer = timer
    }

    private func tick() {
        guard let running = running else { return }
        running.tracker.tick(at: clock())
        save(running.tracker.memory)
        CrashReporter.noteImages()
        upload()
    }

    private func upload(_ done: @escaping () -> Void = {}) {
        guard let running = running else { return done() }
        if let session = recorded(running) {
            running.tracker.addReplayBytes(running.replay.flush(in: session))
        }
        running.uploader.flush(done)
    }

    // MARK: Recording

    /// The visit, if it is one that is recorded.
    private func recorded(_ running: Running) -> Session? {
        guard let session = running.tracker.memory.session, running.tracker.settings.records(session) else { return nil }
        return session
    }

    private func record(_ picture: ScreenPicture, at now: Moment) {
        guard let running = running, let session = recorded(running), let view = running.tracker.memory.view else { return }
        running.tracker.addReplayBytes(running.replay.add(picture, of: view, in: session, at: now.ms))
        updateWatching()
    }

    private func updateWatching() {
        let settings = self.settings
        let next = Watching(
            // While the settings are on their way, taps are noticed and held; pictures would be too large for that.
            taps: settings.clicks && (phase == .asking || phase == .running),
            pictures: running.map { recorded($0) != nil && !$0.frames.isFull } ?? false,
            maskInputs: settings.maskInputs,
            maskText: settings.maskText
        )
        guard next != watching else { return }
        watching = next
        let tell = tellWatchers
        DispatchQueue.main.async { tell(next) }
    }

    private func log(_ message: @autoclosure () -> String) {
        if options.debug { NSLog("InsightFlow: %@", message()) }
    }
}

/// What the watchers of the user interface should do.
struct Watching: Equatable {
    var taps = false
    var pictures = false
    var maskInputs = true
    var maskText = false
}
