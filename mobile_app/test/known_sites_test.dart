import 'package:flutter_test/flutter_test.dart';
import 'package:qrystal/known_sites.dart';

void main() {
  test('allowlisted hosts and subdomains match', () {
    for (final url in [
      'https://www.google.com',
      'https://pay.google.com/x',
      'https://www.amazon.in/deal',
      'https://en.wikipedia.org/wiki/QR_code',
      'https://www.irctc.co.in/nget/train-search',
      'https://upi.npci.org.in',
      'https://uidai.gov.in',
      'https://www.india.gov.in',
      'https://rohan12-stack.github.io',
      'https://rohan12-stack.github.io/portfolio/',
      'HTTPS://GITHUB.COM/flutter',
      'github.com',
      'https://onlinesbi.sbi/',
      'https://www.hdfcbank.com',
    ]) {
      expect(isKnownSafeUrl(url), isTrue, reason: url);
    }
  });

  test('look-alikes and user-content hosts do NOT match', () {
    for (final url in [
      'https://google.com.evil.ru/login',
      'https://evilgoogle.com',
      'https://google-com.tk',
      'http://google.com@evil.ru/x', // userinfo trick: host is evil.ru
      'https://sites.google.com/view/sbi-kyc',
      'https://docs.google.com/forms/d/abc',
      'https://drive.google.com/file/d/abc',
      'https://forms.gle/abc',
      'https://evil.github.io',
      'https://github.io',
      'https://x.rohan12-stack.github.io',
      'https://gist.github.com/someone/abc',
      'https://my-bank.blogspot.com',
      'https://login.firebaseapp.com',
      'https://kyc.web.app',
      'https://sbi.netlify.app',
      'https://sbi.vercel.app',
      'https://sbi.pages.dev',
      'https://secure-sbi-kyc-update.xyz/verify',
      'http://192.168.4.20/login.php',
      'upi://pay?pa=x@upi',
      'mailto:a@google.com',
      '',
      'notgov.in',
    ]) {
      expect(isKnownSafeUrl(url), isFalse, reason: url);
    }
  });

  test('hostOf', () {
    expect(hostOf('https://WWW.Google.com/x'), 'www.google.com');
    expect(hostOf('google.com/maps'), 'google.com');
    expect(hostOf('ftp://google.com'), isNull);
  });
}
