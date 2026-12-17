import Foundation

/// How InsightFlow behaves in your app. The project's settings in the dashboard can make it stricter, never looser.
@objc(InsightFlowOptions)
public final class InsightFlowOptions: NSObject {
    /// Report UIKit view controllers as screens. When off, call `InsightFlow.screen(_:_:)` yourself.
    @objc public var captureScreens = true

    /// Report taps and rage taps.
    @objc public var captureClicks = true

    /// Take pictures of the screens, for heatmaps and session replay.
    @objc public var captureSessions = true

    /// Report uncaught exceptions and crashes.
    @objc public var captureErrors = true

    /// Report how long the app takes to start.
    @objc public var capturePerformance = true

    /// Cover every text input that has content. Password, payment and contact fields are covered in any case.
    @objc public var maskAllInputs = true

    /// Cover all text in pictures and leave labels out of taps.
    @objc public var maskAllText = false

    /// The share of installs that are tracked, from 0 to 1.
    @objc public var sampleRate = 1.0

    /// Store and send nothing until `InsightFlow.setConsent(true)`.
    @objc public var requireConsent = false

    /// Say in the console what the SDK is doing.
    @objc public var debug = false

    @objc override public init() {
        super.init()
    }

    /// A copy that later changes by the app do not reach.
    func frozen() -> InsightFlowOptions {
        let copy = InsightFlowOptions()
        copy.captureScreens = captureScreens
        copy.captureClicks = captureClicks
        copy.captureSessions = captureSessions
        copy.captureErrors = captureErrors
        copy.capturePerformance = capturePerformance
        copy.maskAllInputs = maskAllInputs
        copy.maskAllText = maskAllText
        copy.sampleRate = sampleRate
        copy.requireConsent = requireConsent
        copy.debug = debug
        return copy
    }
}
