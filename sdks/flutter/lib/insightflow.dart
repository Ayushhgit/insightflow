/// Analytics for Flutter apps: visits, screens, time, taps, errors, heatmaps and session replay, sent to your own
/// InsightFlow server.
///
/// Start it with [InsightFlow.runApp], or with [InsightFlow.start] and [InsightFlowApp], and add
/// [InsightFlow.observer] to your navigator.
library;

export 'src/insightflow.dart' show InsightFlow;
export 'src/options.dart' show InsightFlowBeforeSend, InsightFlowEvent, InsightFlowOptions;
export 'src/widgets/app.dart' show InsightFlowApp;
export 'src/widgets/privacy.dart' show InsightFlowBlock, InsightFlowMask;
