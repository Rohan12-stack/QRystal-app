/*
 * qrystal.js: the QRystal URL checker in plain JavaScript (no ML library).
 *
 * The verdict comes from two things, exactly like the Android app
 * (mobile_app/lib/classifier.dart):
 *   1. the known-safe allowlist (port of mobile_app/lib/known_sites.dart):
 *      a well-known site is shown as "Safe (known site)" without the model;
 *   2. otherwise the character-level CNN (backend/training/train_char.py),
 *      run from docs/model.json (format "qrystal-web-v2", written by
 *      backend/training/export_char_web_model.py). preprocess()/encode() are
 *      exact ports of the Python versions.
 *
 * extractFeatures()/explain() (port of featureExtraction() in train_model.py,
 * using Python's urllib.parse rules) are kept only to list human-readable
 * things we noticed in the link. They do NOT affect the verdict.
 *
 * Works in the browser (window.QRystal) and in Node (module.exports) for tests
 * (backend/training/test_web_parity.py + test_web_parity.js).
 */
(function (root) {
  'use strict';

  // ---------- Python urllib.parse.urlparse, ported ----------

  // Python removes these leading characters (C0 control chars + space) ...
  var C0_OR_SPACE = /^[\x00-\x20]+/;
  // ... and deletes these anywhere in the URL.
  var UNSAFE_BYTES = /[\t\r\n]/g;
  var SCHEME_CHARS = /^[A-Za-z0-9+\-.]+$/;
  // Schemes for which urlparse splits ";params" off the last path segment.
  var USES_PARAMS = ['', 'ftp', 'hdl', 'prospero', 'http', 'imap', 'https', 'shttp',
    'rtsp', 'rtsps', 'rtspu', 'sip', 'sips', 'mms', 'sftp', 'tel'];

  function splitNetloc(url, start) {
    var delim = url.length;
    '/?#'.split('').forEach(function (c) {
      var w = url.indexOf(c, start);
      if (w >= 0) delim = Math.min(delim, w);
    });
    return [url.slice(start, delim), url.slice(delim)];
  }

  function checkBracketedNetloc(netloc) {
    var hostAndPort = netloc.slice(netloc.lastIndexOf('@') + 1);
    var open = hostAndPort.indexOf('[');
    if (open < 0) return;
    if (open > 0) throw new Error('Invalid IPv6 URL');
    var rest = hostAndPort.slice(open + 1);
    var close = rest.indexOf(']');
    var host = close >= 0 ? rest.slice(0, close) : rest;
    var port = close >= 0 ? rest.slice(close + 1) : '';
    if (port && port.charAt(0) !== ':') throw new Error('Invalid bracketed host');
    if (host.charAt(0) === 'v') {
      if (!/^v[a-fA-F0-9]+\..+$/.test(host)) throw new Error('Invalid IPvFuture');
    } else if (!isIPv6(host)) {
      throw new Error('Invalid IPv6 host');
    }
  }

  /** Returns {scheme, netloc, path} exactly like Python's urlparse. Throws where Python raises. */
  function pyUrlparse(url) {
    url = url.replace(C0_OR_SPACE, '').replace(UNSAFE_BYTES, '');
    var scheme = '', netloc = '';
    var i = url.indexOf(':');
    if (i > 0 && /^[A-Za-z]/.test(url) && SCHEME_CHARS.test(url.slice(0, i))) {
      scheme = url.slice(0, i).toLowerCase();
      url = url.slice(i + 1);
    }
    if (url.slice(0, 2) === '//') {
      var parts = splitNetloc(url, 2);
      netloc = parts[0];
      url = parts[1];
      var hasOpen = netloc.indexOf('[') >= 0, hasClose = netloc.indexOf(']') >= 0;
      if (hasOpen !== hasClose) throw new Error('Invalid IPv6 URL');
      if (hasOpen && hasClose) checkBracketedNetloc(netloc);
    }
    var h = url.indexOf('#');
    if (h >= 0) url = url.slice(0, h);
    var q = url.indexOf('?');
    if (q >= 0) url = url.slice(0, q);
    // urlparse (not urlsplit) also strips ";params" from the path.
    if (USES_PARAMS.indexOf(scheme) >= 0 && url.indexOf(';') >= 0) {
      var semi;
      if (url.indexOf('/') >= 0) {
        semi = url.indexOf(';', url.lastIndexOf('/'));
        if (semi >= 0) url = url.slice(0, semi);
      } else {
        url = url.slice(0, url.indexOf(';'));
      }
    }
    return { scheme: scheme, netloc: netloc, path: url };
  }

  // ---------- Python ipaddress.ip_address, ported ----------

  function isIPv4(s) {
    var octets = s.split('.');
    if (octets.length !== 4) return false;
    return octets.every(function (o) {
      if (!/^[0-9]{1,3}$/.test(o)) return false;
      if (o.length > 1 && o.charAt(0) === '0') return false; // no leading zeros
      return parseInt(o, 10) <= 255;
    });
  }

  function isIPv6(s) {
    var pct = s.indexOf('%');
    if (pct >= 0) { if (pct === s.length - 1) return false; s = s.slice(0, pct); }
    if (s.indexOf(':') < 0) return false;
    var parts = s.split(':');
    var maxParts = 8;
    if (parts.length && parts[parts.length - 1].indexOf('.') >= 0) {
      if (!isIPv4(parts.pop())) return false;
      parts.push('0');
      maxParts = 8;
    }
    if (parts.length < 3 || parts.length > maxParts + 1) return false;
    var skips = 0;
    for (var i = 1; i < parts.length - 1; i++) if (parts[i] === '') skips++;
    if (skips > 1) return false;
    var lo = parts.length, hi;
    if (skips === 1) {
      if (parts[0] === '' && parts[1] !== '') return false;
      if (parts[parts.length - 1] === '' && parts[parts.length - 2] !== '') return false;
    } else {
      if (parts.length !== maxParts) return false;
      if (parts[0] === '' || parts[parts.length - 1] === '') return false;
    }
    for (i = 0; i < lo; i++) {
      hi = parts[i];
      if (hi === '') continue;
      if (!/^[0-9a-fA-F]{1,4}$/.test(hi)) return false;
    }
    return true;
  }

  function isIpAddress(s) { return isIPv4(s) || isIPv6(s); }

  // Python's len() counts code points; JS .length counts UTF-16 units.
  function pyLen(s) { return Array.from(s).length; }

  // ---------- The 9 features ----------

  var FEATURE_NAMES = ['domain_length', 'have_ip', 'have_at', 'url_length', 'url_depth',
    'redirection', 'https_domain', 'tiny_url', 'prefix_suffix'];

  /** Port of featureExtraction(url) from train_model.py. Returns 9 numbers. */
  function extractFeatures(url) {
    var p;
    try { p = pyUrlparse(url); } catch (e) { return [0, 0, 0, 0, 0, 0, 0, 0, 0]; }
    var domain = p.netloc, path = p.path;
    return [
      pyLen(domain),
      isIpAddress(domain) ? 1 : 0,
      url.indexOf('@') >= 0 ? 1 : 0,
      pyLen(url),
      path.split('/').filter(function (x) { return x !== ''; }).length,
      path.indexOf('//') >= 0 ? 1 : 0,
      p.scheme === 'https' ? 1 : 0,
      (domain.indexOf('tinyurl') >= 0 || domain.indexOf('bit.ly') >= 0) ? 1 : 0,
      domain.indexOf('-') >= 0 ? 1 : 0
    ];
  }

  // ---------- Model input: preprocess() / encode() from train_char.py ----------
  // Python works on Unicode code points, so we do too (never UTF-16 units).

  var MAX_LEN = 200;

  // Code points Python's str.isspace() accepts = what str.strip() removes.
  // (JS String.prototype.trim() uses a different set, so we trim by hand.)
  var PY_WHITESPACE = [0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x1C, 0x1D, 0x1E, 0x1F, 0x20, 0x85, 0xA0,
    0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009,
    0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000];

  function codePoints(s) {
    return Array.from(String(s), function (ch) { return ch.codePointAt(0); });
  }

  /** preprocess() as code points: strip, lowercase, drop one leading
   *  "https://" or "http://", drop trailing "/". */
  function preprocessCodePoints(url) {
    var cps = codePoints(url), start = 0, end = cps.length, i;
    while (start < end && PY_WHITESPACE.indexOf(cps[start]) >= 0) start++;
    while (end > start && PY_WHITESPACE.indexOf(cps[end - 1]) >= 0) end--;
    // Python's str.lower(), reduced to what matters for encode(): ASCII A-Z,
    // plus the only two non-ASCII code points whose lowercase contains ASCII.
    var low = [];
    for (i = start; i < end; i++) {
      var c = cps[i];
      if (c >= 0x41 && c <= 0x5A) low.push(c + 32);
      else if (c === 0x0130) low.push(0x69, 0x0307); // capital I with dot -> 'i' + combining dot
      else if (c === 0x212A) low.push(0x6B);         // KELVIN SIGN -> 'k'
      else low.push(c);
    }
    var from = 0;
    ['https://', 'http://'].some(function (p) {
      for (var j = 0; j < p.length; j++) if (low[j] !== p.charCodeAt(j)) return false;
      from = p.length;
      return true;
    });
    var to = low.length;
    while (to > from && low[to - 1] === 0x2F) to--;
    return low.slice(from, to);
  }

  /** preprocess(): the cleaned-up text the model reads. */
  function preprocess(url) {
    return preprocessCodePoints(url).map(function (c) { return String.fromCodePoint(c); }).join('');
  }

  /** encode(): printable ASCII 32..126 -> 1..95, anything else -> 96,
   *  cut to 200 characters, pad with 0. Returns an Int32Array(200). */
  function encode(url, maxLen) {
    maxLen = maxLen || MAX_LEN;
    var ids = new Int32Array(maxLen), cps = preprocessCodePoints(url);
    var n = Math.min(cps.length, maxLen);
    for (var i = 0; i < n; i++) ids[i] = (cps[i] >= 32 && cps[i] <= 126) ? cps[i] - 31 : 96;
    return ids;
  }

  // ---------- Character-level CNN (inference only) ----------
  // Embedding(97, 32) -> Conv1D(128, k=3/5/7, padding 'same', relu) ->
  // GlobalMaxPooling1D -> Concatenate(384) -> Dense(64, relu) -> Dense(1, sigmoid).
  // Dropout does nothing at prediction time.
  //
  // Speed trick: the embedding and each convolution are both linear, so for
  // every kernel offset j and every character c we precompute once
  //   table[j][c][f] = sum_d embedding[c][d] * kernel[j][d][f]
  // and a convolution output is then just k table lookups-and-adds per
  // position (about 0.4M additions per URL instead of ~12M multiply-adds).

  /** Turn the parsed model.json into a ready-to-run model (call once). */
  function loadModel(json) {
    if (!json || json.format !== 'qrystal-web-v2') {
      throw new Error('model.json has format ' + (json && json.format) + ', expected qrystal-web-v2');
    }
    var V = json.vocab, D = json.embedDim, E = json.embedding.w;
    var convs = json.convs.map(function (c) {
      var k = c.kernelSize, F = c.filters, W = c.w;
      var table = new Float64Array(k * V * F);
      for (var j = 0; j < k; j++) {
        for (var ch = 0; ch < V; ch++) {
          var t = (j * V + ch) * F;
          for (var d = 0; d < D; d++) {
            var e = E[ch * D + d], w = (j * D + d) * F;
            if (e === 0) continue;
            for (var f = 0; f < F; f++) table[t + f] += e * W[w + f];
          }
        }
      }
      return { k: k, pad: (k - 1) >> 1, filters: F, table: table, bias: Float64Array.from(c.b) };
    });
    var dense = json.dense.map(function (l) {
      return { units: l.units, activation: l.activation, w: Float64Array.from(l.w), b: Float64Array.from(l.b) };
    });
    var width = convs.reduce(function (s, c) { return s + c.filters; }, 0);
    return {
      format: json.format, maxLen: json.maxLen, vocab: V,
      threshold: json.threshold == null ? 0.5 : json.threshold,
      metrics: json.metrics || null,
      convs: convs, dense: dense,
      _pooled: new Float64Array(width),
      _acc: new Float64Array(Math.max.apply(null, convs.map(function (c) { return c.filters; })))
    };
  }

  /** Probability (0..1) that the encoded URL (Int32Array from encode()) is malicious. */
  function predictIds(model, ids) {
    var n = ids.length, V = model.vocab, pooled = model._pooled, acc = model._acc, off = 0;
    for (var b = 0; b < model.convs.length; b++) {
      var c = model.convs[b], F = c.filters, T = c.table, f;
      for (f = 0; f < F; f++) pooled[off + f] = 0; // relu then max-pool = max(0, max over positions)
      for (var p = 0; p < n; p++) {
        for (f = 0; f < F; f++) acc[f] = c.bias[f];
        for (var j = 0; j < c.k; j++) {
          var q = p + j - c.pad; // 'same' padding: positions outside 0..n-1 add nothing
          if (q < 0 || q >= n) continue;
          var t = (j * V + ids[q]) * F;
          for (f = 0; f < F; f++) acc[f] += T[t + f];
        }
        for (f = 0; f < F; f++) if (acc[f] > pooled[off + f]) pooled[off + f] = acc[f];
      }
      off += F;
    }
    var x = pooled;
    model.dense.forEach(function (l) {
      var out = new Float64Array(l.units), I = x.length;
      for (var o = 0; o < l.units; o++) {
        var s = l.b[o];
        for (var i = 0; i < I; i++) s += x[i] * l.w[i * l.units + o];
        out[o] = l.activation === 'relu' ? Math.max(0, s)
          : l.activation === 'sigmoid' ? 1 / (1 + Math.exp(-s)) : s;
      }
      x = out;
    });
    return x[0];
  }

  /** Probability (0..1) that the URL is malicious, from the char model only. */
  function predict(model, url) {
    return predictIds(model, encode(url, model.maxLen));
  }

  // ---------- Known-safe allowlist (port of mobile_app/lib/known_sites.dart) ----------
  // Keep these three lists identical to known_sites.dart.
  // Matching rule: host == domain, or host ends with "." + domain.
  // Hosts where anyone can publish content are deliberately NOT allowlisted.

  var KNOWN_SAFE_DOMAINS = [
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
    // Government (gov.in and nic.in cover uidai.gov.in, india.gov.in, ...)
    'gov.in', 'nic.in', 'irctc.co.in',
    // News / jobs
    'ndtv.com', 'thehindu.com', 'indianexpress.com', 'indiatimes.com',
    'hindustantimes.com', 'bbc.com', 'bbc.co.uk', 'naukri.com',
    'internshala.com'
  ];

  /** Safe only as exactly this host (no subdomains). */
  var KNOWN_SAFE_EXACT_HOSTS = [
    'rohan12-stack.github.io' // Rohan's own site; NOT all of github.io
  ];

  /** Subdomains of allowlisted domains where anyone can publish content. */
  var USER_CONTENT_EXCEPTIONS = [
    'sites.google.com', 'docs.google.com', 'drive.google.com',
    'script.google.com', 'groups.google.com', 'colab.research.google.com',
    'translate.google.com', 'gist.github.com'
  ];

  function hostMatches(host, domain) {
    return host === domain || host.slice(-(domain.length + 1)) === '.' + domain;
  }

  // Dart's String.trim() set: Unicode White_Space plus U+FEFF.
  var DART_WS = '[\\t\\n\\v\\f\\r \\x85\\xA0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]';
  var DART_TRIM = new RegExp('^' + DART_WS + '+|' + DART_WS + '+$', 'g');
  var REG_NAME_OK = /[A-Za-z0-9\-._~!$&'()*+,;=]/;
  var UNRESERVED = /[A-Za-z0-9\-._~]/;
  var DART_INT = /^[+-]?([0-9]+|0[xX][0-9A-Fa-f]+)$/;

  function pctByte(b) { return '%' + (b < 16 ? '0' : '') + b.toString(16).toUpperCase(); }

  // Dart Uri's reg-name host normalisation: keep allowed characters, decode
  // %XX only when it is an unreserved character, percent-encode the rest as
  // UTF-8. Returns null where Dart's Uri.tryParse fails.
  function normalizeDartHost(h) {
    var out = '';
    for (var i = 0; i < h.length; i++) {
      var ch = h.charAt(i);
      if (ch === '%') {
        var hex = h.substr(i + 1, 2);
        if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
          var dec = String.fromCharCode(parseInt(hex, 16));
          out += UNRESERVED.test(dec) ? dec : '%' + hex.toUpperCase();
          i += 2;
        } else out += '%25';
      } else if (REG_NAME_OK.test(ch)) {
        out += ch;
      } else if ('[]:/?#@'.indexOf(ch) >= 0) {
        return null;
      } else {
        var cp = h.codePointAt(i), bytes;
        if (cp > 0xFFFF) i++;
        if (cp < 0x80) bytes = [cp];
        else if (cp < 0x800) bytes = [0xC0 | cp >> 6, 0x80 | cp & 63];
        else if (cp < 0x10000) bytes = [0xE0 | cp >> 12, 0x80 | cp >> 6 & 63, 0x80 | cp & 63];
        else bytes = [0xF0 | cp >> 18, 0x80 | cp >> 12 & 63, 0x80 | cp >> 6 & 63, 0x80 | cp & 63];
        out += bytes.map(pctByte).join('');
      }
    }
    return out;
  }

  /** Host of url in lowercase, or null if it is not an http(s) URL. Gives the
   *  same results as hostOf() in known_sites.dart, which uses Dart's
   *  Uri.tryParse, so we copy Dart's rules (not the browser's URL class).
   *  A URL without a scheme (e.g. "google.com/maps") is read as http.
   *  Bracketed IPv6 hosts return null here; they are never allowlisted. */
  function hostOf(url) {
    var u = String(url).replace(DART_TRIM, '');
    if (!u) return null;
    if (u.indexOf('://') < 0) {
      // "mailto:x@google.com", "upi:..." have another scheme: not http.
      // ("google.com:8080/x" is a host with a port, not a scheme.)
      if (/^[a-z][a-z0-9+.\-]*:(?!\d)/i.test(u)) return null;
      u = 'http://' + u;
    }
    var m = /^([A-Za-z][A-Za-z0-9+.\-]*):/.exec(u);
    if (!m) return null;
    var scheme = m[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') return null;
    var rest = u.slice(m[0].length);
    if (!/^[\/\\]{2}/.test(rest)) return null; // Dart treats "\" like "/"
    rest = rest.slice(2);
    var end = rest.search(/[\/\\?#]/);
    var authority = end < 0 ? rest : rest.slice(0, end);
    var at = authority.indexOf('@');
    if (at >= 0) {
      // Dart fails on a second "@" or on "[" / "]" in the user info.
      if (authority.indexOf('@', at + 1) >= 0 || /[\[\]]/.test(authority.slice(0, at))) return null;
      authority = authority.slice(at + 1);
    }
    if (authority.charAt(0) === '[') return null;
    var colon = authority.indexOf(':'), host = authority;
    if (colon >= 0) {
      host = authority.slice(0, colon);
      var port = authority.slice(colon + 1); // Dart: empty, or int.parse() must accept it
      if (port !== '' && !DART_INT.test(port.replace(DART_TRIM, ''))) return null;
    }
    host = normalizeDartHost(host);
    return host ? host.toLowerCase() : null;
  }

  /** True if host is on the known-safe allowlist. */
  function isKnownSafeHost(host) {
    var h = String(host).toLowerCase(), i;
    if (!h) return false;
    for (i = 0; i < USER_CONTENT_EXCEPTIONS.length; i++) if (hostMatches(h, USER_CONTENT_EXCEPTIONS[i])) return false;
    if (KNOWN_SAFE_EXACT_HOSTS.indexOf(h) >= 0) return true;
    for (i = 0; i < KNOWN_SAFE_DOMAINS.length; i++) if (hostMatches(h, KNOWN_SAFE_DOMAINS[i])) return true;
    return false;
  }

  /** True if the URL points to a known-safe site. */
  function isKnownSafeUrl(url) {
    var host = hostOf(url);
    return host !== null && isKnownSafeHost(host);
  }

  // ---------- The verdict (same rules as classifier.dart) ----------

  /** Allowlist first, then the char model. model = result of loadModel(). */
  function classify(model, url) {
    if (isKnownSafeUrl(url)) {
      return { url: url, knownSite: true, probability: 0, malicious: false, label: 'Safe (known site)' };
    }
    var p = predict(model, url);
    var bad = p >= model.threshold;
    return { url: url, knownSite: false, probability: p, malicious: bad, label: bad ? 'Not safe' : 'Safe' };
  }

  // ---------- Things we noticed (explanations only; NOT the verdict) ----------

  /** Neutral, human-readable notes about the link's shape (f = extractFeatures(url)).
   *  They only describe the link: the verdict comes from classify(). */
  function explain(url, f) {
    var s = [];
    if (f[0] === 0) s.push('No website name could be read from this text');
    if (f[1]) s.push('Uses an IP address instead of a website name');
    if (f[2]) s.push('Contains an “@” symbol (sometimes used to hide the real address)');
    if (f[5]) s.push('Has “//” inside the path (sometimes used for redirects)');
    if (f[7]) s.push('Uses a link shortener, so the real destination is hidden');
    if (f[8]) s.push('Website name contains a hyphen (-)');
    if (f[3] > 75) s.push('Long link (' + f[3] + ' characters)');
    if (f[0] !== 0) s.push(f[6] ? 'Uses HTTPS (an encrypted connection; phishing sites can use it too)'
      : 'Does not use HTTPS');
    return s;
  }

  var api = {
    FEATURE_NAMES: FEATURE_NAMES,
    MAX_LEN: MAX_LEN,
    KNOWN_SAFE_DOMAINS: KNOWN_SAFE_DOMAINS,
    KNOWN_SAFE_EXACT_HOSTS: KNOWN_SAFE_EXACT_HOSTS,
    USER_CONTENT_EXCEPTIONS: USER_CONTENT_EXCEPTIONS,
    pyUrlparse: pyUrlparse,
    extractFeatures: extractFeatures,
    preprocess: preprocess,
    encode: encode,
    loadModel: loadModel,
    predictIds: predictIds,
    predict: predict,
    hostOf: hostOf,
    isKnownSafeHost: isKnownSafeHost,
    isKnownSafeUrl: isKnownSafeUrl,
    classify: classify,
    explain: explain,
    THRESHOLD: 0.5
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QRystal = api;
})(this);
