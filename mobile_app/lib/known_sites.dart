// lib/known_sites.dart
//
// Known-safe allowlist. A URL whose host is one of these well-known sites is
// shown as "Safe (known site)" without asking the model. The model was
// trained on a dataset where big, clean sites are sometimes scored high
// (e.g. github.com, amazon.in), so this avoids scaring users on sites
// everybody knows.
//
// Matching rule: host == domain, or host ends with "." + domain.
// So "pay.google.com" matches "google.com", but "evilgoogle.com" and
// "google.com.evil.ru" do not.
//
// Deliberately NOT allowlisted: hosts where anyone can publish content,
// because they are phishing favourites (github.io as a whole, blogspot.com,
// sites.google.com, docs.google.com, drive.google.com, forms.gle,
// firebaseapp.com, web.app, 000webhostapp.com, pages.dev, netlify.app,
// vercel.app, wixsite.com, weebly.com, ...). They go to the model like any
// other URL.

/// Domains that are safe together with all their subdomains.
const List<String> knownSafeDomains = [
  // Google
  'google.com', 'google.co.in', 'youtube.com', 'youtu.be', 'gmail.com',
  'android.com',
  // Amazon
  'amazon.in', 'amazon.com', 'primevideo.com',
  // Reference / learning
  'wikipedia.org', 'wikimedia.org', 'stackoverflow.com', 'python.org',
  'flutter.dev', 'dart.dev', 'kaggle.com', 'coursera.org', 'udemy.com',
  'khanacademy.org', 'w3schools.com', 'geeksforgeeks.org', 'mozilla.org',
  'leetcode.com', 'hackerrank.com',
  // Developer / tech
  'github.com', 'microsoft.com', 'live.com', 'outlook.com', 'office.com',
  'bing.com', 'apple.com', 'icloud.com', 'openai.com', 'chatgpt.com',
  'anthropic.com', 'claude.ai',
  // Social / messaging
  'whatsapp.com', 'wa.me', 'instagram.com', 'facebook.com', 'fb.com',
  'messenger.com', 'meta.com', 'threads.net', 'linkedin.com', 'x.com',
  'twitter.com', 'reddit.com', 'telegram.org', 't.me', 'zoom.us',
  // Entertainment / shopping
  'netflix.com', 'spotify.com', 'hotstar.com', 'flipkart.com', 'myntra.com',
  'meesho.com', 'swiggy.com', 'zomato.com', 'bigbasket.com', 'jiomart.com',
  'makemytrip.com', 'goibibo.com', 'olacabs.com', 'uber.com',
  // Payments / UPI
  'paytm.com', 'phonepe.com', 'razorpay.com', 'cred.club', 'paypal.com',
  'npci.org.in', 'bhimupi.org.in',
  // Banks
  'sbi.co.in', 'onlinesbi.sbi', 'sbicard.com', 'hdfcbank.com',
  'icicibank.com', 'axisbank.com', 'kotak.com', 'pnbindia.in',
  'bankofbaroda.in', 'canarabank.com', 'unionbankofindia.co.in',
  'idfcfirstbank.com', 'yesbank.in', 'indusind.com', 'rbi.org.in',
  // Investing / insurance
  'nseindia.com', 'bseindia.com', 'zerodha.com', 'groww.in', 'upstox.com',
  'licindia.in',
  // Telecom
  'jio.com', 'airtel.in', 'myvi.in', 'bsnl.co.in',
  // Government (gov.in and nic.in cover uidai.gov.in, india.gov.in,
  // incometax.gov.in, digilocker.gov.in, epfindia.gov.in, ...)
  'gov.in', 'nic.in', 'irctc.co.in',
  // News / jobs
  'ndtv.com', 'thehindu.com', 'indianexpress.com', 'indiatimes.com',
  'hindustantimes.com', 'bbc.com', 'bbc.co.uk', 'naukri.com',
  'internshala.com',
];

/// Hosts that are safe only as exactly this host (no subdomains).
const List<String> knownSafeExactHosts = [
  'rohan12-stack.github.io', // Rohan's own site; NOT all of github.io
];

/// Subdomains of allowlisted domains where anyone can publish content or that
/// act as open proxies. These are never treated as known-safe.
const List<String> userContentExceptions = [
  'sites.google.com', 'docs.google.com', 'drive.google.com',
  'script.google.com', 'groups.google.com', 'colab.research.google.com',
  'translate.google.com', 'gist.github.com',
];

bool _hostMatches(String host, String domain) =>
    host == domain || host.endsWith('.$domain');

/// Host of [url] in lowercase, or null if it is not an http(s) URL.
/// A URL without a scheme (e.g. "google.com/maps") is read as http.
String? hostOf(String url) {
  var u = url.trim();
  if (u.isEmpty) return null;
  if (!u.contains('://')) {
    // "mailto:x@google.com", "upi:..." etc. have another scheme: not http.
    // ("google.com:8080/x" is a host with a port, not a scheme.)
    if (RegExp(r'^[a-z][a-z0-9+.\-]*:(?!\d)', caseSensitive: false)
        .hasMatch(u)) {
      return null;
    }
    u = 'http://$u';
  }
  final uri = Uri.tryParse(u);
  if (uri == null) return null;
  final scheme = uri.scheme.toLowerCase();
  if (scheme != 'http' && scheme != 'https') return null;
  final host = uri.host.toLowerCase();
  return host.isEmpty ? null : host;
}

/// True if [host] is on the known-safe allowlist.
bool isKnownSafeHost(String host) {
  final h = host.toLowerCase();
  if (h.isEmpty) return false;
  for (final ex in userContentExceptions) {
    if (_hostMatches(h, ex)) return false;
  }
  if (knownSafeExactHosts.contains(h)) return true;
  for (final d in knownSafeDomains) {
    if (_hostMatches(h, d)) return true;
  }
  return false;
}

/// True if the URL points to a known-safe site.
bool isKnownSafeUrl(String url) {
  final host = hostOf(url);
  return host != null && isKnownSafeHost(host);
}
