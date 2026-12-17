import Foundation

/// Turns what happens in the app into events: visits, screens, time, taps, errors. Knows nothing of UIKit, files or the
/// network. Not thread-safe: the client calls it on its queue.
final class Tracker {
    /// Calls held back until the next visit begins.
    private static let maxWaiting = 200
    /// A link explains the screen that follows it, not one much later.
    private static let linkLife: TimeInterval = 10

    private(set) var memory: Memory
    var settings: Settings

    private let app: String
    private let emit: (Event) -> Void
    private var window = (width: 0, height: 0)
    /// What the app says is on display. It may have been said in the background, before there is a visit to show it in.
    private var current: Screen?
    /// Foreground time is counted up to this uptime; nil in the background.
    private var countedTo: TimeInterval?
    private var unreported = 0.0
    private var waiting: [(signal: Signal, at: Moment)] = []
    private var link: (link: Link, at: Moment)?
    private var openedBy: Link?
    private var burst = TapBurst()

    init(app: String, memory: Memory, settings: Settings, emit: @escaping (Event) -> Void) {
        self.app = app
        self.memory = memory
        self.settings = settings
        self.emit = emit
    }

    var isInForeground: Bool { countedTo != nil }

    private var opening: Opening? {
        get { memory.opening }
        set { memory.opening = newValue }
    }

    // MARK: Launch

    /// Files the report of the crash that ended the last process under the visit and the screen it happened in. Comes
    /// before `begin`, while `memory` is still what that process had saved.
    func recover(_ crash: CrashReport) {
        let ms = crash.ms, moment = Moment(ms: ms, up: 0)
        if memory.launch != crash.launch {
            // It died before it had saved anything: this is about the process before.
            memory.view = nil
            memory.counting = nil
            opening = crash.wasInBackground ? nil : Opening(cold: true, at: Moment(ms: min(crash.launch, ms), up: 0))
        }
        if let opened = opening {
            // It died before its first frame, and people saw that happen.
            opening = nil
            if memory.session?.isOver(at: opened.at.ms) ?? true { startSession(at: opened.at) }
            send("$app_open", ["cold": opened.cold], at: opened.at)
        }
        guard let session = memory.session, ms >= session.start, !session.isOver(at: ms) else {
            // Between two visits, in the background. Nobody was there, so the next visit reports it.
            return waiting.append((.error(crash.error), moment))
        }
        if let from = memory.counting, ms > from {
            // Time is reported every 15 seconds; this is what had not been reported when the process died.
            send("$engagement", ["engaged_ms": min(ms - from, 30_000)], at: moment)
        }
        report(crash.error, at: moment)
        memory.session?.last = max(session.last, ms)
    }

    /// A new process: nothing is on display yet.
    func begin(launch: Int64) {
        memory.launch = launch
        memory.opening = nil
        memory.view = nil
        memory.counting = nil
        memory.session?.restarts += 1
    }

    // MARK: Signals

    func handle(_ signal: Signal, at now: Moment) {
        switch signal {
        case .foreground(let cold): open(cold: cold, at: now)
        case .opened(let startMs): completeOpening(startMs: startMs)
        case .background: close(at: now)
        case .window(let width, let height): window = (width, height)
        case .link(let opened):
            link = (opened, now)
            if opening != nil || !isInForeground { openedBy = opened }
        case .screen(let screen) where opening == nil && !isInForeground:
            current = screen
        case .reset:
            reset(at: now)
        default:
            if opening != nil || !isVisitOn(at: now) {
                if waiting.count < Tracker.maxWaiting { waiting.append((signal, now)) }
            } else {
                perform(signal, at: now)
            }
        }
    }

    /// In the background a visit goes on until it expires; nothing that happens there prolongs it or starts a new one.
    private func isVisitOn(at now: Moment) -> Bool {
        isInForeground || memory.session.map { !$0.isOver(at: now.ms) } ?? false
    }

    private func perform(_ signal: Signal, at now: Moment) {
        if isInForeground { keepVisit(at: now) }
        switch signal {
        case .screen(let screen):
            current = screen
            show(screen, at: now)
        case .tap(let tap):
            self.tap(tap, at: now)
        case .track(let name, let properties):
            send(String(name.prefix(200)), properties, at: now)
        case .identify(let user, let traits):
            memory.user = String(user.prefix(200))
            send("$identify", traits, at: now)
        case .error(let error):
            report(error, at: now)
        default:
            break
        }
    }

    // MARK: Visits

    private func open(cold: Bool, at now: Moment) {
        guard !isInForeground else { return }
        if memory.session?.isOver(at: now.ms) ?? true { startSession(at: now) }
        memory.session?.last = now.ms
        memory.counting = now.ms
        countedTo = now.up
        unreported = 0
        opening = Opening(cold: cold, at: now)
    }

    /// `$app_open` goes first, though it takes until now to know all about it; what happened meanwhile follows.
    private func completeOpening(startMs: Int?) {
        guard let opened = opening else { return }
        opening = nil
        let held = waiting
        waiting = []
        let first = current ?? held.lazy.compactMap { $0.signal.screen }.first
        let time: Int? = settings.performance ? startMs : nil
        let address: String? = openedBy.map { Links.clean($0.url) }
        send("$app_open", ["cold": opened.cold, "start_ms": time, "link": address], at: opened.at, url: first.map { url(of: $0) })
        openedBy = nil
        // The time until the first screen was there counts for that screen.
        if let screen = first {
            current = screen
            show(screen, at: opened.at)
        }
        for item in held { handle(item.signal, at: item.at.ms < opened.at.ms ? opened.at : item.at) }
    }

    private func close(at now: Moment) {
        completeOpening(startMs: nil)
        guard isInForeground else { return }
        endBurst(at: now)
        tick(at: now)
        send("$app_background", at: now)
        memory.session?.last = now.ms
        memory.counting = nil
        countedTo = nil
    }

    private func startSession(at now: Moment) {
        memory.session = Session(at: now.ms)
        memory.visitor.visits += 1
        memory.view = nil
    }

    /// Activity in the foreground prolongs the visit, or starts the next one when it has been open for a day.
    private func keepVisit(at now: Moment) {
        if memory.session?.isOver(at: now.ms) ?? true { continueInNewSession(at: now) }
        if let last = memory.session?.last, last < now.ms { memory.session?.last = now.ms }
    }

    private func continueInNewSession(at now: Moment) {
        startSession(at: now)
        countedTo = now.up
        memory.counting = now.ms
        unreported = 0
        send("$app_open", ["cold": false], at: now, url: current.map { url(of: $0) })
        if let screen = current { show(screen, at: now) }
    }

    /// Forgets the person. In the middle of a visit that starts a new one; while a visit is only beginning, or between two
    /// visits, the next `$app_open` simply belongs to someone new.
    private func reset(at now: Moment) {
        let isOnDisplay = isInForeground && opening == nil
        if isOnDisplay {
            endBurst(at: now)
            leave(at: now)
        }
        waiting.removeAll { if case .identify = $0.signal { return true } else { return false } }
        memory.visitor = Visitor(at: now.ms)
        memory.user = nil
        memory.session = nil
        memory.view = nil
        if isOnDisplay {
            continueInNewSession(at: now)
        } else if let opening = opening {
            startSession(at: opening.at)
        }
    }

    func addReplayBytes(_ count: Int) {
        memory.session?.replayBytes += count
    }

    // MARK: Screens and time

    private func show(_ screen: Screen, at now: Moment) {
        guard memory.view?.screen != screen else { return }
        leave(at: now)
        var campaign = "", referrer: String?
        if let opened = link, now.up - opened.at.up < Tracker.linkLife {
            campaign = Links.campaign(of: opened.link.url)
            referrer = opened.link.referrer.map(Links.clean)
        }
        link = nil
        memory.view = ScreenView(id: Ids.view(), screen: screen, url: url(of: screen))
        send("$pageview", Properties(written: screen.properties), at: now, url: url(of: screen, campaign: campaign), referrer: referrer)
    }

    private func leave(at now: Moment) {
        count(to: now)
        guard let view = memory.view else { return }
        let active = Int(view.active.rounded())
        send("$pageleave", ["engaged_ms": takeUnreported(at: now), "total_engaged_ms": active, "duration_ms": active], at: now)
        memory.view = nil
    }

    /// Reports the time since the last report. Called every 15 seconds in the foreground.
    func tick(at now: Moment) {
        guard isInForeground, opening == nil else { return }
        keepVisit(at: now)
        count(to: now)
        let engaged = takeUnreported(at: now)
        if engaged > 0 { send("$engagement", ["engaged_ms": engaged], at: now) }
    }

    private func count(to now: Moment) {
        guard let from = countedTo else { return }
        // A longer gap than a tick means the process was stopped: by a debugger, or on a Mac that slept.
        let passed = min(max(0, now.up - from), 30) * 1000
        countedTo = now.up
        unreported += passed
        memory.view?.active += passed
    }

    private func takeUnreported(at now: Moment) -> Int {
        defer {
            unreported = 0
            memory.counting = isInForeground ? now.ms : nil
        }
        return Int(unreported.rounded())
    }

    // MARK: Taps and errors

    private func tap(_ tap: Tap, at now: Moment) {
        guard settings.clicks else { return }
        send("$click", properties(of: tap), at: now)
        if let ended = burst.add(tap, on: memory.view, at: now.up) { report(ended, at: now) }
    }

    /// Reports a burst of taps once nothing was tapped for a second.
    func settleTaps(at now: Moment) {
        if burst.isOver(at: now.up) { endBurst(at: now) }
    }

    private func endBurst(at now: Moment) {
        if let ended = burst.end() { report(ended, at: now) }
    }

    private func report(_ ended: TapBurst.Ended, at now: Moment) {
        send("$rageclick", properties(of: ended.tap, clicks: ended.clicks), at: now, in: ended.view)
    }

    private func properties(of tap: Tap, clicks: Int? = nil) -> Properties {
        let label = settings.maskText ? "" : Label.tidy(tap.label ?? "")
        let id = Label.tidy(tap.id ?? "")
        let selector = !id.isEmpty ? "#\(id)" : label.isEmpty ? tap.type : "\(tap.type) \"\(label)\""
        let text: String? = label.isEmpty ? nil : label
        let x = wholeNumber(tap.x), y = wholeNumber(tap.y)
        return ["x": x, "y": y, "ex": tap.ex, "ey": tap.ey, "selector": selector, "text": text, "tag": tap.type, "clicks": clicks]
    }

    private func report(_ error: ErrorReport, at now: Moment) {
        guard settings.errors else { return }
        let message = String(error.message.prefix(500))
        let source = String(error.source.prefix(500))
        let stack = String(error.stack.prefix(2000))
        let facts: Properties = ["message": message, "source": source, "stack": stack, "fatal": error.fatal]
        send("$exception", error.properties.adding(facts), at: now)
    }

    // MARK: Events

    private func url(of screen: Screen, campaign: String = "") -> String {
        Links.screen(app: app, name: screen.name, campaign: campaign)
    }

    private func send(
        _ name: String, _ properties: Properties = .none, at now: Moment,
        in view: ScreenView? = nil, url: String? = nil, referrer: String? = nil
    ) {
        guard let session = memory.session else { return }
        let view = view ?? memory.view
        let address: String = url ?? view?.url ?? Links.screen(app: app, name: "")
        let size: (width: Int, height: Int)? = window.width > 0 ? window : nil
        let isFirstVisit: Int? = memory.visitor.visits == 1 ? 1 : nil
        var fields: [(String, Any?)] = [("u", Ids.uuid()), ("n", name), ("t", now.ms), ("s", session.id), ("p", view?.id)]
        fields += [("i", memory.user), ("url", address), ("r", referrer)]
        fields += [("dw", size?.width), ("dh", size?.height), ("vh", size?.height)]
        fields += [("nv", isFirstVisit), ("pr", JSON.Raw(json: properties.json))]
        let json = JSON.object(fields)
        emit(Event(visitor: memory.visitor, session: session.id, ms: now.ms, json: json))
    }
}

/// Safe for any number: converting infinity or NaN would stop the app.
func wholeNumber(_ value: Double) -> Int {
    value.isFinite ? Int(max(-1_000_000, min(1_000_000, value)).rounded()) : 0
}
