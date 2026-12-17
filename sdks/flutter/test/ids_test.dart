import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/ids.dart';

void main() {
  test('sampling gives an id the same value as the web tracker does', () {
    // Worked out with the JavaScript that the dashboard's own SDK uses.
    expect(unitOf(''), closeTo(0.504342900008043, 1e-12));
    expect(unitOf('a'), closeTo(0.8908105597111421, 1e-12));
    expect(unitOf('6f0c1c0e-6f0e-4b57-9a30-0f5b7c0f5a11'), closeTo(0.9775847082439775, 1e-12));
    expect(unitOf('mj10oyeg-1f2e3d4c5b6a:replay'), closeTo(0.23011000483066543, 1e-12));
  });

  test('ids have the form the server expects', () {
    expect(uuid(), matches(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'));
    expect(uuid(), isNot(uuid()));
    expect(sessionIdAt(1765432100000), matches(r'^mj10oujk-[0-9a-f]{12}$'));
    expect(randomHex(20), matches(r'^[0-9a-f]{20}$'));
  });
}
