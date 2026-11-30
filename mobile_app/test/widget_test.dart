// Smoke test: the home screen renders its title, button and footer.
import 'package:flutter_test/flutter_test.dart';

import 'package:qrystal/main.dart';

void main() {
  testWidgets('Home screen shows title, scan button and footer',
      (WidgetTester tester) async {
    await tester.pumpWidget(const QRDetectionApp());
    expect(find.text('QRystal'), findsOneWidget);
    expect(find.text('Scan QR Code'), findsOneWidget);
    expect(find.text('Done by Rohan'), findsOneWidget);
  });
}
