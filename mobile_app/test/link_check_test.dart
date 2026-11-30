// Widget test for the link-catcher bubble with a mocked Android channel.
// Uses an allowlisted URL and a "no link" case, so the native TFLite runtime
// is not needed on the test host.
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qrystal/link_check.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('qrystal/link');
  final calls = <MethodCall>[];

  void mockLaunch(String action, String text) {
    calls.clear();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, (call) async {
      calls.add(call);
      switch (call.method) {
        case 'getLaunch':
          return {'action': action, 'text': text};
        case 'openInBrowser':
          return true;
        default:
          return null;
      }
    });
  }

  testWidgets('known site from a VIEW intent shows safe + Open in browser',
      (tester) async {
    mockLaunch('android.intent.action.VIEW', 'https://www.irctc.co.in/nget');
    await tester.pumpWidget(const LinkCheckApp());
    await tester.pumpAndSettle();
    expect(find.text('Safe to open (known site)'), findsOneWidget);
    expect(find.text('https://www.irctc.co.in/nget'), findsOneWidget);
    expect(find.text('Checked offline by QRystal'), findsOneWidget);
    await tester.tap(find.text('Open in browser'));
    await tester.pumpAndSettle();
    final open = calls.firstWhere((c) => c.method == 'openInBrowser');
    expect(open.arguments, {'url': 'https://www.irctc.co.in/nget'});
    expect(calls.any((c) => c.method == 'close'), isTrue);
  });

  testWidgets('shared text without a link shows "No web link found"',
      (tester) async {
    mockLaunch('android.intent.action.SEND', 'hello, no link here');
    await tester.pumpWidget(const LinkCheckApp());
    await tester.pumpAndSettle();
    expect(find.text('No web link found'), findsOneWidget);
  });

  testWidgets('shared text with a known link extracts the URL',
      (tester) async {
    mockLaunch('android.intent.action.SEND',
        'Pay here: https://upi.npci.org.in/x thanks');
    await tester.pumpWidget(const LinkCheckApp());
    await tester.pumpAndSettle();
    expect(find.text('https://upi.npci.org.in/x'), findsOneWidget);
    expect(find.text('Safe to open (known site)'), findsOneWidget);
  });
}
