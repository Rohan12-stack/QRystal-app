/*
 * qrystal.js: URL feature extraction + the QRystal neural network, in plain JavaScript.
 *
 * Feature extraction is a faithful port of featureExtraction() in
 * backend/training/train_model.py, which uses Python's urllib.parse.urlparse.
 * We copy Python's parsing rules (not the browser's URL class) so the website
 * feeds the model exactly the same 9 numbers the model was trained on.
 *
 * Works in the browser (window.QRystal) and in Node (module.exports) for tests.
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

  // ---------- The neural network (inference only) ----------
  // Same layers as train_model.py. Dropout does nothing at prediction time.

  function batchNorm(x, l) {
    return x.map(function (v, i) {
      return (v - l.moving_mean[i]) / Math.sqrt(l.moving_variance[i] + l.epsilon) * l.gamma[i] + l.beta[i];
    });
  }

  function dense(x, l) {
    var out = l.bias.slice();
    for (var j = 0; j < out.length; j++) {
      for (var i = 0; i < x.length; i++) out[j] += x[i] * l.kernel[i][j];
      if (l.activation === 'relu') out[j] = Math.max(0, out[j]);
      else if (l.activation === 'sigmoid') out[j] = 1 / (1 + Math.exp(-out[j]));
    }
    return out;
  }

  /** model = parsed model.json. Returns probability (0..1) that the URL is malicious. */
  function predict(model, features) {
    var x = features.slice();
    model.layers.forEach(function (l) {
      x = l.type === 'batchnorm' ? batchNorm(x, l) : dense(x, l);
    });
    return x[0];
  }

  // ---------- Human-readable signals ----------

  function explain(url, f) {
    var s = [];
    if (f[1]) s.push({ bad: true, text: 'Uses an IP address instead of a website name' });
    if (f[2]) s.push({ bad: true, text: 'Contains an “@” symbol, which can hide the real address' });
    if (f[5]) s.push({ bad: true, text: 'Has “//” inside the path, a sign of redirection' });
    if (f[7]) s.push({ bad: true, text: 'Uses a link shortener, which hides the real destination' });
    if (f[8]) s.push({ bad: true, text: 'Website name contains a hyphen (-), common in look-alike sites' });
    if (!f[6]) s.push({ bad: true, text: 'Does not use HTTPS (no secure connection)' });
    if (f[3] > 75) s.push({ bad: true, text: 'Very long link (' + f[3] + ' characters)' });
    if (f[0] === 0) s.push({ bad: true, text: 'No website name could be read from this text' });
    if (f[6]) s.push({ bad: false, text: 'Uses HTTPS' });
    return s;
  }

  var api = {
    FEATURE_NAMES: FEATURE_NAMES,
    pyUrlparse: pyUrlparse,
    extractFeatures: extractFeatures,
    predict: predict,
    explain: explain,
    THRESHOLD: 0.5
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QRystal = api;
})(this);
