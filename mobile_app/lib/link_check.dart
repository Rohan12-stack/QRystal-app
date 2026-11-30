// lib/link_check.dart
//
// The "link catcher" bubble. Runs in LinkCheckActivity (a transparent Android
// activity) through the Dart entrypoint linkCheckMain() in main.dart.
//
// Flow: Android hands us a link (Open with / default link opener), shared
// text or selected text -> we find the URL -> classify it offline with the
// same classifier as the main app -> a round QRystal bubble slides in from
// the right edge and expands into a card with the verdict. The link is never
// opened automatically.
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'classifier.dart';

const _channel = MethodChannel('qrystal/link');

class LinkCheckApp extends StatelessWidget {
  const LinkCheckApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'QRystal',
      debugShowCheckedModeBanner: false,
      color: Colors.transparent,
      theme: ThemeData(
        primarySwatch: Colors.blue,
        scaffoldBackgroundColor: Colors.transparent,
        canvasColor: Colors.transparent,
      ),
      home: const LinkBubblePage(),
    );
  }
}

enum _Stage { checking, result, noLink, error }

class LinkBubblePage extends StatefulWidget {
  const LinkBubblePage({super.key});

  @override
  State<LinkBubblePage> createState() => _LinkBubblePageState();
}

class _LinkBubblePageState extends State<LinkBubblePage>
    with TickerProviderStateMixin {
  final UrlClassifier _classifier = UrlClassifier();

  late final AnimationController _slide = AnimationController(
      vsync: this, duration: const Duration(milliseconds: 380));
  late final AnimationController _expand = AnimationController(
      vsync: this, duration: const Duration(milliseconds: 320));

  _Stage _stage = _Stage.checking;
  String? _url;
  Verdict? _verdict;
  bool _copied = false;
  bool _closing = false;
  String? _notice;

  @override
  void initState() {
    super.initState();
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'newLaunch') {
        await _handleLaunch(call.arguments);
      }
    });
    _start();
  }

  @override
  void dispose() {
    _slide.dispose();
    _expand.dispose();
    _classifier.close();
    super.dispose();
  }

  Future<void> _start() async {
    _slide.forward();
    dynamic launch;
    try {
      launch = await _channel.invokeMethod('getLaunch');
    } catch (_) {
      launch = null;
    }
    await _handleLaunch(launch);
  }

  Future<void> _handleLaunch(dynamic launch) async {
    final map = (launch is Map) ? launch : const {};
    final action = map['action'] as String?;
    final text = (map['text'] as String?)?.trim() ?? '';

    String? url;
    if (action == 'android.intent.action.VIEW') {
      url = text.isEmpty ? null : text;
    } else {
      url = extractFirstUrl(text);
      // Selected text like "evil-site.tk/login" (no scheme, no www.).
      if (url == null &&
          text.isNotEmpty &&
          !text.contains(RegExp(r'\s')) &&
          RegExp(r'^[^@/]+\.[a-z]{2,}(/.*)?$', caseSensitive: false)
              .hasMatch(text)) {
        url = 'http://$text';
      }
    }

    if (!mounted) return;
    setState(() {
      _url = url;
      _verdict = null;
      _copied = false;
      _notice = null;
      _stage = url == null ? _Stage.noLink : _Stage.checking;
    });
    if (url == null) {
      _expand.forward();
      return;
    }

    try {
      if (!isKnownSafeUrl(url)) await _classifier.load();
      final v = _classifier.classify(url);
      // Let the slide-in finish before expanding, so the motion reads well.
      await _slide.forward().orCancel.catchError((_) {});
      if (!mounted) return;
      setState(() {
        _verdict = v;
        _stage = _Stage.result;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _stage = _Stage.error);
    }
    _expand.forward();
  }

  Future<void> _close() async {
    if (_closing) return;
    _closing = true;
    await _expand.reverse();
    await _slide.reverse();
    try {
      await _channel.invokeMethod('close');
    } catch (_) {
      await SystemNavigator.pop();
    }
  }

  Future<void> _open() async {
    final url = _url;
    if (url == null) return;
    bool ok = false;
    try {
      ok = await _channel.invokeMethod<bool>('openInBrowser', {'url': url}) ??
          false;
    } catch (_) {
      ok = false;
    }
    if (ok) {
      await _close();
    } else if (mounted) {
      setState(() => _notice = 'No browser app found to open this link.');
    }
  }

  Future<void> _copy() async {
    final url = _url;
    if (url == null) return;
    await Clipboard.setData(ClipboardData(text: url));
    if (mounted) setState(() => _copied = true);
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.of(context).size;
    final cardWidth = (size.width - 16 - 64 - 24).clamp(200.0, 320.0);

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _close();
      },
      child: Scaffold(
        backgroundColor: Colors.transparent,
        body: Stack(
          children: [
            // Tap anywhere outside the bubble to close.
            Positioned.fill(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: _close,
                child: const SizedBox.expand(),
              ),
            ),
            Positioned(
              right: 0,
              top: size.height * 0.38,
              child: SlideTransition(
                position: Tween<Offset>(
                        begin: const Offset(1.2, 0), end: Offset.zero)
                    .animate(CurvedAnimation(
                        parent: _slide, curve: Curves.easeOutBack)),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    SizeTransition(
                      sizeFactor: CurvedAnimation(
                          parent: _expand, curve: Curves.easeOutCubic),
                      axis: Axis.horizontal,
                      alignment: Alignment.centerRight,
                      child: FadeTransition(
                        opacity: _expand,
                        child: SizedBox(
                          width: cardWidth,
                          child: _buildCard(),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    _buildLogo(),
                    const SizedBox(width: 8),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Color get _accent {
    switch (_stage) {
      case _Stage.result:
        return _verdict!.malicious
            ? const Color(0xFFD32F2F)
            : const Color(0xFF2E7D32);
      case _Stage.checking:
        return Colors.blueGrey;
      case _Stage.noLink:
      case _Stage.error:
        return Colors.grey.shade700;
    }
  }

  Widget _buildLogo() {
    return GestureDetector(
      onTap: () {}, // don't close when the bubble itself is tapped
      child: Container(
        width: 64,
        height: 64,
        padding: const EdgeInsets.all(3),
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: _accent,
          boxShadow: const [
            BoxShadow(
                color: Colors.black38, blurRadius: 10, offset: Offset(0, 3)),
          ],
        ),
        child: Stack(
          alignment: Alignment.center,
          children: [
            ClipOval(
              child: Image.asset('assets/logo.jpeg',
                  width: 58, height: 58, fit: BoxFit.cover),
            ),
            if (_stage == _Stage.checking)
              const SizedBox(
                width: 62,
                height: 62,
                child: CircularProgressIndicator(
                    strokeWidth: 3, color: Colors.white),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildCard() {
    final accent = _accent;
    String title;
    IconData icon;
    String? sub;
    switch (_stage) {
      case _Stage.checking:
        title = 'Checking link...';
        icon = Icons.hourglass_top;
        break;
      case _Stage.noLink:
        title = 'No web link found';
        icon = Icons.link_off;
        sub = 'QRystal checks http/https links.';
        break;
      case _Stage.error:
        title = "Couldn't check this link";
        icon = Icons.error_outline;
        break;
      case _Stage.result:
        final v = _verdict!;
        if (v.malicious) {
          title = 'Not safe';
          icon = Icons.warning_amber_rounded;
        } else {
          title = v.knownSite ? 'Safe to open (known site)' : 'Safe to open';
          icon = Icons.verified_user;
        }
        sub = v.knownSite
            ? 'Well-known site'
            : 'Risk score: ${(v.probability * 100).toStringAsFixed(1)}%';
        break;
    }

    return GestureDetector(
      onTap: () {}, // absorb taps so they don't close the bubble
      child: Material(
        color: Colors.white,
        elevation: 8,
        borderRadius: BorderRadius.circular(22),
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: accent, width: 2),
          ),
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(children: [
                Icon(icon, color: accent, size: 22),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(title,
                      style: TextStyle(
                          color: accent,
                          fontSize: 17,
                          fontWeight: FontWeight.bold)),
                ),
              ]),
              if (_url != null) ...[
                const SizedBox(height: 6),
                Text(
                  _url!,
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13, color: Colors.black87),
                ),
              ],
              if (sub != null) ...[
                const SizedBox(height: 4),
                Text(sub,
                    style:
                        const TextStyle(fontSize: 12, color: Colors.black54)),
              ],
              if (_notice != null) ...[
                const SizedBox(height: 4),
                Text(_notice!,
                    style: const TextStyle(fontSize: 12, color: Colors.red)),
              ],
              const SizedBox(height: 6),
              _buildButtons(accent),
              const Text('Checked offline by QRystal',
                  style: TextStyle(fontSize: 10, color: Colors.black38)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildButtons(Color accent) {
    final primary = ElevatedButton.styleFrom(
      backgroundColor: accent,
      foregroundColor: Colors.white,
      visualDensity: VisualDensity.compact,
    );
    const compact = VisualDensity.compact;

    if (_stage == _Stage.result && !_verdict!.malicious) {
      return Wrap(spacing: 8, children: [
        ElevatedButton.icon(
            style: primary,
            onPressed: _open,
            icon: const Icon(Icons.open_in_browser, size: 18),
            label: const Text('Open in browser')),
        TextButton(
            style: TextButton.styleFrom(visualDensity: compact),
            onPressed: _close,
            child: const Text('Close')),
      ]);
    }
    if (_stage == _Stage.result || _stage == _Stage.error) {
      return Wrap(
        spacing: 4,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          ElevatedButton(
              style: primary, onPressed: _close, child: const Text('Close')),
          TextButton(
              style: TextButton.styleFrom(
                  visualDensity: compact, foregroundColor: Colors.black54),
              onPressed: _copy,
              child: Text(_copied ? 'Copied' : 'Copy link')),
          TextButton(
              style: TextButton.styleFrom(
                  visualDensity: compact,
                  foregroundColor: Colors.black45,
                  textStyle: const TextStyle(fontSize: 12)),
              onPressed: _open,
              child: const Text('Open anyway')),
        ],
      );
    }
    return Align(
      alignment: Alignment.centerLeft,
      child: TextButton(
          style: TextButton.styleFrom(visualDensity: compact),
          onPressed: _close,
          child: const Text('Close')),
    );
  }
}
