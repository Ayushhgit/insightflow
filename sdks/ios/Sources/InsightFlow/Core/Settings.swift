import Foundation

/// The project's settings, as every upload response brings them.
struct ProjectSettings: Codable, Equatable {
    var replayEnabled: Bool?
    var replaySampleRate: Double?
    var sampleRate: Double?
    var captureClicks: Bool?
    var captureErrors: Bool?
    var capturePerformance: Bool?
    var maskAllInputs: Bool?
    var maskAllText: Bool?
    var requireConsent: Bool?

    init() {}

    /// Field by field, so that one the server changes does not cost the others.
    init(config: [String: Any]) {
        replayEnabled = config["replay_enabled"] as? Bool
        replaySampleRate = config["replay_sample_rate"] as? Double
        sampleRate = config["sample_rate"] as? Double
        captureClicks = config["capture_clicks"] as? Bool
        captureErrors = config["capture_errors"] as? Bool
        capturePerformance = config["capture_performance"] as? Bool
        maskAllInputs = config["mask_all_inputs"] as? Bool
        maskAllText = config["mask_all_text"] as? Bool
        requireConsent = config["require_consent"] as? Bool
    }
}

/// What the app's options and the project's settings allow together: the stricter of the two wins.
struct Settings: Equatable {
    var clicks, errors, performance, replay: Bool
    var maskInputs, maskText, requireConsent: Bool
    var sampleRate, replaySampleRate: Double

    init(options: InsightFlowOptions, project: ProjectSettings) {
        clicks = options.captureClicks && project.captureClicks ?? true
        errors = options.captureErrors && project.captureErrors ?? true
        performance = options.capturePerformance && project.capturePerformance ?? true
        replay = options.captureSessions && project.replayEnabled ?? true
        maskInputs = options.maskAllInputs || project.maskAllInputs ?? true
        maskText = options.maskAllText || project.maskAllText ?? false
        requireConsent = options.requireConsent || project.requireConsent ?? false
        sampleRate = min(options.sampleRate, project.sampleRate ?? 1)
        replaySampleRate = project.replaySampleRate ?? 1
    }

    func tracks(_ visitor: Visitor) -> Bool {
        unit(visitor.id) < sampleRate
    }

    func records(_ session: Session) -> Bool {
        replay && session.replayBytes < ReplayWriter.maxBytes && unit(session.id + ":replay") < replaySampleRate
    }
}
