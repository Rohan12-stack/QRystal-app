/* app.js: QRystal website UI (camera scanning, image upload, paste link, result card). */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var model = null;
  var modelPromise = fetch('model.json')
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function (json) { model = QRystal.loadModel(json); return model; });
  modelPromise.catch(function () {}); // reported when a link is checked

  // ---------- Tabs ----------
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  function selectTab(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    });
    if (focus) tab.focus();
    if (tab.id !== 'tab-camera') stopCamera();
    if (tab.id === 'tab-paste') $('url-input').focus();
  }
  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () { selectTab(tab); });
    tab.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); selectTab(tabs[(i + d + tabs.length) % tabs.length], true); }
    });
  });

  // ---------- Showing a result ----------
  function showResult(text) {
    var resultEl = $('result');
    modelPromise.then(function () {
      // Verdict: known-safe allowlist first, then the character-level model
      // (same rules as the Android app).
      var v = QRystal.classify(model, text);
      var bad = v.malicious;

      $('verdict').className = 'verdict ' + (bad ? 'bad' : 'safe');
      $('verdict-title').textContent = v.label;
      if (v.knownSite) {
        $('verdict-sub').textContent = 'This is a well-known website on QRystal’s safe list, ' +
          'so the model was not needed. Still check the address carefully.';
        $('meter').hidden = true;
      } else {
        var pct = (v.probability * 100).toFixed(1);
        $('verdict-sub').textContent = (bad ? 'Better not to open it. ' : 'Probably safe to open. ') +
          'Risk score: ' + pct + '%';
        $('meter').hidden = false;
        $('meter-fill').style.width = Math.max(2, v.probability * 100) + '%';
      }
      $('result-url').textContent = text; // textContent: shown as text, never as a link

      var note = $('scheme-note');
      if (!/^\s*https?:\/\//i.test(text)) {
        note.hidden = false;
        note.textContent = 'This doesn’t start with http:// or https://, so it may not be a normal web link. ' +
          'QRystal checked it exactly as written; treat the result with extra caution.';
      } else note.hidden = true;

      // "Things we noticed": neutral notes about the link's shape. They are
      // explanations only; the verdict above comes from the model / safe list.
      var list = $('signals');
      list.textContent = '';
      QRystal.explain(text, QRystal.extractFeatures(text)).forEach(function (s) {
        var li = document.createElement('li');
        li.className = 'note';
        li.textContent = s;
        list.appendChild(li);
      });

      // What the character model reads (lowercased, no http(s)://, max 200 characters).
      var seen = Array.from(QRystal.preprocess(text));
      $('model-input').textContent = seen.slice(0, QRystal.MAX_LEN).join('') || '(empty)';
      $('model-input-note').textContent = seen.length > QRystal.MAX_LEN
        ? 'Only the first ' + QRystal.MAX_LEN + ' of ' + seen.length + ' characters are read.'
        : seen.length + ' characters.';

      resultEl.hidden = false;
      resultEl.focus({ preventScroll: true });
      resultEl.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    }).catch(function (e) {
      console.error(e);
      alert('Sorry, the QRystal model could not be loaded. Please check your connection and reload the page.');
    });
  }

  $('copy-url').addEventListener('click', function () {
    var btn = this;
    navigator.clipboard.writeText($('result-url').textContent).then(function () {
      btn.textContent = 'Copied';
      setTimeout(function () { btn.textContent = 'Copy'; }, 1500);
    }).catch(function () { btn.textContent = 'Copy failed'; });
  });

  $('check-another').addEventListener('click', function () {
    $('result').hidden = true;
    var active = tabs.filter(function (t) { return t.getAttribute('aria-selected') === 'true'; })[0];
    if (active.id === 'tab-camera') startCamera();
    else if (active.id === 'tab-upload') { $('file-input').value = ''; $('dropzone').focus(); }
    else { $('url-input').value = ''; $('url-input').focus(); }
    window.scrollTo({ top: document.querySelector('.checker').offsetTop - 8, behavior: 'smooth' });
  });

  // ---------- QR decoding helpers ----------
  var work = document.createElement('canvas');
  var ctx = work.getContext('2d', { willReadFrequently: true });

  // Grey-scale box blur, in place. Merges the round dots of "designer" QR codes
  // into solid blocks, which jsQR reads much more reliably.
  function blurGray(d, w, h, r) {
    var g = new Float32Array(w * h), t = new Float32Array(w * h), i, x, y, k, s, n;
    for (i = 0; i < g.length; i++) g[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      s = 0; n = 0;
      for (k = -r; k <= r; k++) if (x + k >= 0 && x + k < w) { s += g[y * w + x + k]; n++; }
      t[y * w + x] = s / n;
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      s = 0; n = 0;
      for (k = -r; k <= r; k++) if (y + k >= 0 && y + k < h) { s += t[(y + k) * w + x]; n++; }
      i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = s / n;
    }
  }

  function decodeFrom(source, w, h, maxSide, inversion, blur) {
    var s = Math.min(1, maxSide / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
    work.width = cw; work.height = ch;
    ctx.drawImage(source, 0, 0, cw, ch);
    var img = ctx.getImageData(0, 0, cw, ch);
    if (blur) blurGray(img.data, cw, ch, blur);
    var code = jsQR(img.data, cw, ch, { inversionAttempts: inversion || 'attemptBoth' });
    return code && code.data ? code.data : null;
  }

  // ---------- Camera ----------
  var stream = null, rafId = 0, lastScan = 0, torchOn = false, frameNo = 0;
  var video = $('video');

  function setCamStatus(msg) { $('camera-status').textContent = msg; }

  function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCamStatus('Your browser can’t use the camera here. Try “Upload image” instead.');
      return;
    }
    setCamStatus('Starting camera…');
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then(function (s) {
        stream = s;
        video.srcObject = s;
        return video.play();
      })
      .then(function () {
        $('camera-box').classList.add('live');
        $('stop-camera').hidden = false;
        setCamStatus('Looking for a QR code…');
        var track = stream.getVideoTracks()[0];
        var caps = track.getCapabilities ? track.getCapabilities() : {};
        $('torch').hidden = !caps.torch;
        rafId = requestAnimationFrame(scanLoop);
      })
      .catch(function (e) {
        stopCamera();
        setCamStatus(e && e.name === 'NotAllowedError'
          ? 'Camera permission was blocked. Allow it in your browser settings, or use “Upload image”.'
          : 'Couldn’t start the camera (' + (e && e.name || 'error') + '). Try “Upload image” instead.');
      });
  }

  function stopCamera() {
    cancelAnimationFrame(rafId);
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; torchOn = false;
    video.srcObject = null;
    $('camera-box').classList.remove('live');
    $('stop-camera').hidden = true;
    $('torch').hidden = true;
    $('torch').setAttribute('aria-pressed', 'false');
  }

  function scanLoop(t) {
    if (!stream) return;
    if (t - lastScan > 120 && video.readyState >= 2 && video.videoWidth) {
      lastScan = t;
      frameNo++;
      // Every other frame, also try the blurred version (helps with dotted QR codes).
      var text = decodeFrom(video, video.videoWidth, video.videoHeight, 720, 'dontInvert', frameNo % 2 ? 0 : 2);
      if (text) {
        if (navigator.vibrate) navigator.vibrate(60);
        stopCamera();
        setCamStatus('QR code found.');
        showResult(text);
        return;
      }
    }
    rafId = requestAnimationFrame(scanLoop);
  }

  $('start-camera').addEventListener('click', startCamera);
  $('stop-camera').addEventListener('click', function () { stopCamera(); setCamStatus(''); });
  $('torch').addEventListener('click', function () {
    if (!stream) return;
    torchOn = !torchOn;
    var btn = this;
    stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: torchOn }] })
      .then(function () { btn.setAttribute('aria-pressed', torchOn); })
      .catch(function () { torchOn = false; });
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden) stopCamera(); });

  // ---------- Upload ----------
  function setUpStatus(msg) { $('upload-status').textContent = msg; }

  function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { setUpStatus('That file isn’t an image.'); return; }
    setUpStatus('Reading QR code…');
    $('result').hidden = true;
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var w = img.naturalWidth, h = img.naturalHeight, text = null;
      // Try a few sizes (big photos often decode better when scaled down),
      // then the same sizes again with a light blur for dotted / designer QR codes.
      [[1000, 0], [1600, 0], [600, 0], [2400, 0], [400, 0], [1000, 2], [600, 1], [1600, 3], [400, 1]].some(function (a) {
        text = decodeFrom(img, w, h, a[0], 'attemptBoth', a[1]);
        return !!text;
      });
      URL.revokeObjectURL(url);
      if (text) { setUpStatus('QR code found.'); showResult(text); return; }
      tryBarcodeDetector(img).then(function (t) {
        if (t) { setUpStatus('QR code found.'); showResult(t); }
        else setUpStatus('No QR code found in this image. Try a sharper or closer picture.');
      });
    };
    img.onerror = function () { URL.revokeObjectURL(url); setUpStatus('Couldn’t open this image.'); };
    img.src = url;
  }

  // Some browsers (Chrome on Android) have a built-in QR reader: a useful second try.
  function tryBarcodeDetector(img) {
    if (!('BarcodeDetector' in window)) return Promise.resolve(null);
    try {
      return new BarcodeDetector({ formats: ['qr_code'] }).detect(img)
        .then(function (r) { return r.length ? r[0].rawValue : null; })
        .catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  $('file-input').addEventListener('change', function () { handleFile(this.files[0]); });
  var dz = $('dropzone');
  ['dragenter', 'dragover'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('drag'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('drag'); });
  });
  dz.addEventListener('drop', function (e) { handleFile(e.dataTransfer.files[0]); });
  dz.tabIndex = 0;
  dz.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file-input').click(); }
  });
  // Paste an image (e.g. a screenshot) anywhere while on the Upload tab.
  document.addEventListener('paste', function (e) {
    if ($('panel-upload').hidden) return;
    var items = (e.clipboardData && e.clipboardData.files) || [];
    if (items[0]) handleFile(items[0]);
  });

  // ---------- Paste link ----------
  $('paste-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $('url-input').value;
    if (v.trim()) showResult(v.trim());
  });
})();
