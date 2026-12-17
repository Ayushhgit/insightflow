import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/options.dart';
import 'package:insightflow/src/settings.dart';

void main() {
  test('the stricter of the app and the project wins', () {
    final settings = Settings(
      const InsightFlowOptions(captureClicks: false, maskAllInputs: false, sampleRate: 0.5, replaySampleRate: 0.2),
      {
        'capture_clicks': true,
        'capture_errors': false,
        'mask_all_inputs': true,
        'replay_enabled': true,
        'replay_sample_rate': 0,
        'require_consent': true,
        'sample_rate': 0.8,
      },
    );
    expect(settings.captureClicks, isFalse);
    expect(settings.captureErrors, isFalse);
    expect(settings.capturePerformance, isTrue);
    expect(settings.captureSessions, isTrue);
    expect(settings.maskAllInputs, isTrue);
    expect(settings.maskAllText, isFalse);
    expect(settings.sampleRate, 0.5);
    expect(settings.replaySampleRate, 0);
    expect(settings.requireConsent, isTrue);
  });

  test('settings that make no sense change nothing', () {
    final settings =
        Settings(const InsightFlowOptions(), {'sample_rate': 'all', 'capture_clicks': null, 'mask_all_text': 1});
    expect(settings.sampleRate, 1);
    expect(settings.captureClicks, isTrue);
    expect(settings.maskAllText, isFalse);
  });
}
