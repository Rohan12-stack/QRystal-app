#!/usr/bin/env node
/*
 * test_web_parity.js: the Node.js half of test_web_parity.py.
 *
 *   node backend/training/test_web_parity.js <cases.json>
 *
 * <cases.json> is written by test_web_parity.py (URLs with Python encode()
 * results and Keras probabilities). Without it, only the checks that need no
 * Python run (encode fixture, allowlist, lists).
 * Loads docs/js/qrystal.js and docs/model.json exactly like the website does.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const Q = require(path.join(ROOT, 'docs', 'js', 'qrystal.js'));
const TOL = 1e-4;
let failures = 0;
function fail(msg) { failures++; if (failures <= 30) console.log('  FAIL ' + msg); }
const show = (s) => JSON.stringify(s.length > 80 ? s.slice(0, 77) + '...' : s);
const sameIds = (a, b) => a.length === b.length && Array.prototype.every.call(a, (v, i) => v === b[i]);

// ---- 1. Model: encode + probability + label vs Python/Keras ----
const t0 = Date.now();
const model = Q.loadModel(JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'model.json'), 'utf8')));
console.log(`model.json loaded and prepared in ${Date.now() - t0} ms`);

const casesFile = process.argv[2];
if (casesFile) {
  const data = JSON.parse(fs.readFileSync(casesFile, 'utf8'));
  let maxDiff = 0, worst = null, labelMismatch = 0, encodeMismatch = 0, prepMismatch = 0;
  const groups = {};
  const t1 = Date.now();
  for (const c of data.cases) {
    groups[c.group] = (groups[c.group] || 0) + 1;
    const ids = Q.encode(c.url);
    if (!sameIds(ids, c.ids)) { encodeMismatch++; fail('encode ' + show(c.url)); }
    if (Q.preprocess(c.url) !== c.preprocessed) { prepMismatch++; fail('preprocess ' + show(c.url)); }
    const p = Q.predict(model, c.url);
    const d = Math.abs(p - c.prob);
    if (!(d <= maxDiff)) { maxDiff = d; worst = c.url; }
    if (!(d <= TOL)) fail(`prob ${show(c.url)} js=${p} keras=${c.prob}`);
    if ((p >= data.threshold) !== (c.prob >= data.threshold)) { labelMismatch++; fail('label ' + show(c.url)); }
  }
  const ms = (Date.now() - t1) / data.cases.length;
  console.log(`cases: ${data.cases.length} (${Object.entries(groups).map(([k, v]) => k + '=' + v).join(', ')})`);
  console.log(`encode mismatches: ${encodeMismatch}, preprocess mismatches: ${prepMismatch}`);
  console.log(`max |JS - Keras| probability: ${maxDiff.toExponential(2)} (at ${show(worst)}), tolerance ${TOL}`);
  console.log(`label mismatches: ${labelMismatch}`);
  console.log(`average JS prediction time: ${ms.toFixed(2)} ms`);

  console.log('\nReal-world URLs (verdict = allowlist first, then model):');
  for (const c of data.cases.filter((x) => x.group === 'real')) {
    const v = Q.classify(model, c.url);
    const pct = (Q.predict(model, c.url) * 100).toFixed(1).padStart(5);
    console.log(`  ${pct}%  ${v.label.padEnd(17)}  ${c.url}`);
  }
} else {
  console.log('(no cases file: skipping the Keras comparison; run test_web_parity.py for it)');
}

// ---- 2. encode() vs the Python-generated fixture the Dart app tests use ----
const vecs = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile_app', 'test', 'fixtures', 'encode_vectors.json'), 'utf8'));
let vecBad = 0;
for (const v of vecs) {
  if (!sameIds(Q.encode(v.url), v.ids) || Q.preprocess(v.url) !== v.preprocessed) { vecBad++; fail('fixture ' + show(v.url)); }
}
console.log(`\nencode_vectors.json fixture: ${vecs.length - vecBad}/${vecs.length} identical`);

// ---- 3. Allowlist: same lists as known_sites.dart ----
const dartLib = fs.readFileSync(path.join(ROOT, 'mobile_app', 'lib', 'known_sites.dart'), 'utf8');
function dartList(name) {
  const m = new RegExp('List<String>\\s+' + name + '\\s*=\\s*\\[([\\s\\S]*?)\\];').exec(dartLib);
  if (!m) throw new Error('list ' + name + ' not found in known_sites.dart');
  const body = m[1].replace(/\/\/.*$/gm, '');
  return [...body.matchAll(/'([^']*)'/g)].map((x) => x[1]);
}
[['knownSafeDomains', Q.KNOWN_SAFE_DOMAINS], ['knownSafeExactHosts', Q.KNOWN_SAFE_EXACT_HOSTS],
  ['userContentExceptions', Q.USER_CONTENT_EXCEPTIONS]].forEach(([name, js]) => {
  const dart = dartList(name);
  const same = JSON.stringify(dart) === JSON.stringify(js);
  if (!same) fail(`list ${name} differs from known_sites.dart`);
  console.log(`allowlist ${name}: ${dart.length} entries, ${same ? 'identical' : 'DIFFERENT'} to Dart`);
});

// ---- 4. Allowlist decisions = mobile_app/test/known_sites_test.dart ----
const dartTest = fs.readFileSync(path.join(ROOT, 'mobile_app', 'test', 'known_sites_test.dart'), 'utf8');
function dartTestUrls(title) {
  const start = dartTest.indexOf(title);
  const m = /for \(final url in \[([\s\S]*?)\]\)/.exec(dartTest.slice(start));
  // Drop "// comments" (they follow whitespace; the "//" inside URLs follows ":").
  return [...m[1].replace(/(^|\s)\/\/[^'\n]*$/gm, '').matchAll(/'([^']*)'/g)].map((x) => x[1]);
}
const yes = dartTestUrls('allowlisted hosts and subdomains match');
const no = dartTestUrls('look-alikes and user-content hosts do NOT match');
let allowOk = 0;
yes.forEach((u) => { if (Q.isKnownSafeUrl(u)) allowOk++; else fail('should be known-safe: ' + show(u)); });
no.forEach((u) => { if (!Q.isKnownSafeUrl(u)) allowOk++; else fail('should NOT be known-safe: ' + show(u)); });
const hostCases = [['https://WWW.Google.com/x', 'www.google.com'], ['google.com/maps', 'google.com'], ['ftp://google.com', null]];
hostCases.forEach(([u, h]) => { if (Q.hostOf(u) === h) allowOk++; else fail(`hostOf ${show(u)} = ${Q.hostOf(u)}, want ${h}`); });
// Extra tricks (checked against Dart's Uri.tryParse when this port was written).
const B = '\\';
const extra = [
  ['http://google.com' + B + '@evil.ru/x', true],   // Dart: "\" ends the host, host = google.com
  ['http://evil.ru' + B + '@google.com/x', false],
  ['https://google.com.evil.ru', false], ['https://www.google.com.', false],
  ['https://a@b@google.com/', false],                // Dart cannot parse it
  ['https://GOOGLE.COM:443/x', true], ['https://google.com:abc/', false],
  ['https://goo%67le.com/', true],                  // %67 = "g", decoded by Dart
  ['https://docs.google.com.evil.ru/', false], ['https://DOCS.Google.com/x', false],
  ['  https://www.google.com  ', true], ['https://youtube.com/watch?v=1', true],
];
extra.forEach(([u, want]) => { if (Q.isKnownSafeUrl(u) === want) allowOk++; else fail(`extra allowlist ${show(u)} want ${want}`); });
const allowTotal = yes.length + no.length + hostCases.length + extra.length;
console.log(`allowlist decisions: ${allowOk}/${allowTotal} as expected ` +
  `(known_sites_test.dart: ${yes.length} safe, ${no.length} not safe, ${hostCases.length} hostOf; ${extra.length} extra)`);

console.log(failures ? `\nFAILED (${failures} problems)` : '\nALL WEB PARITY CHECKS PASSED');
process.exit(failures ? 1 : 0);
