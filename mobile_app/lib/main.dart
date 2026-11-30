// lib/main.dart
import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:qr_code_tools/qr_code_tools.dart'; // decode QR from gallery

import 'classifier.dart';
import 'link_check.dart';

void main() {
  runApp(const QRDetectionApp());
}

/// Entry point for LinkCheckActivity (the transparent link-catcher bubble).
@pragma('vm:entry-point')
void linkCheckMain() {
  runApp(const LinkCheckApp());
}

const _appChannel = MethodChannel('qrystal/app');

class QRDetectionApp extends StatelessWidget {
  const QRDetectionApp({super.key});
  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'QRystal',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(primarySwatch: Colors.blue),
      home: const HomePage(),
    );
  }
}

/// Home page
class HomePage extends StatelessWidget {
  const HomePage({super.key});

  void _openScanChoice(BuildContext context) {
    showModalBottomSheet(
      context: context,
      builder: (ctx) => SizedBox(
        height: 140,
        child: Column(
          children: [
            ListTile(
              leading: const Icon(Icons.camera_alt),
              title: const Text('Use Camera'),
              onTap: () {
                Navigator.pop(ctx);
                Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => const CameraScannerPage()),
                );
              },
            ),
            ListTile(
              leading: const Icon(Icons.photo_library),
              title: const Text('Upload from Gallery'),
              onTap: () {
                Navigator.pop(ctx);
                Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => const GalleryPickerPage()),
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text(
          'QRystal',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        centerTitle: true,
      ),
      body: Stack(
        children: [
          Positioned.fill(
            child: Image.asset(
              'assets/UIbg.jpg',
              fit: BoxFit.cover,
            ),
          ),
          Center(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 28.0),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                const Text(
                  'Detect malicious URLs from QR codes',
                  style: TextStyle(
                      fontSize: 18,
                      color: Colors.white,
                      fontWeight: FontWeight.bold),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 28),
                ElevatedButton.icon(
                  icon: const Icon(Icons.qr_code_scanner),
                  label: const Text('Scan QR Code'),
                  style: ElevatedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(
                        vertical: 14, horizontal: 18),
                    textStyle: const TextStyle(fontSize: 18),
                  ),
                  onPressed: () => _openScanChoice(context),
                ),
                const SizedBox(height: 18),
                const Text(
                  'Tip: Use camera for real-time scanning. Use gallery to analyze a stored image.',
                  style: TextStyle(
                      color: Colors.white, fontWeight: FontWeight.bold),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 18),
                const Text(
                  'Tip: set QRystal as your link opener (default browser) to '
                  'check every scanned link automatically.',
                  style: TextStyle(
                      color: Colors.white, fontWeight: FontWeight.bold),
                  textAlign: TextAlign.center,
                ),
                TextButton.icon(
                  icon: const Icon(Icons.settings, color: Colors.white),
                  label: const Text(
                    'Open default apps settings',
                    style: TextStyle(
                        color: Colors.white,
                        decoration: TextDecoration.underline,
                        decorationColor: Colors.white),
                  ),
                  onPressed: () async {
                    try {
                      await _appChannel
                          .invokeMethod('openDefaultAppsSettings');
                    } catch (_) {}
                  },
                ),
              ]),
            ),
          ),
          Positioned(
            left: 10,
            bottom: 40,
            child: const Text(
              'Done by Rohan',
              style: TextStyle(
                fontSize: 14,
                color: Colors.white,
                fontWeight: FontWeight.bold,
                fontStyle: FontStyle.italic,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Camera scanner page
class CameraScannerPage extends StatefulWidget {
  const CameraScannerPage({super.key});

  @override
  State<CameraScannerPage> createState() => _CameraScannerPageState();
}

class _CameraScannerPageState extends State<CameraScannerPage> {
  final MobileScannerController cameraController = MobileScannerController();
  final UrlClassifier _classifier = UrlClassifier();
  bool _modelLoaded = false;
  String? _lastUrl;
  Verdict? _lastVerdict;
  String _message = 'Point the camera at a QR code';
  bool _handling = false;

  @override
  void initState() {
    super.initState();
    _loadModel();
  }

  @override
  void dispose() {
    cameraController.dispose();
    _classifier.close();
    super.dispose();
  }

  Future<void> _loadModel() async {
    try {
      await _classifier.load();
      if (!mounted) return;
      setState(() => _modelLoaded = true);
      debugPrint('[INFO] ✅ Model loaded successfully');
    } catch (e) {
      debugPrint('[ERROR] ❌ Failed to load model: $e');
      if (!mounted) return;
      setState(() => _message = 'Failed to load model');
    }
  }


  Future<void> _predictAndSet(String url) async {
    if (!_modelLoaded && !isKnownSafeUrl(url)) {
      setState(() => _message = 'Model not loaded yet');
      return;
    }
    try {
      final v = _classifier.classify(url);
      setState(() {
        _lastUrl = url;
        _lastVerdict = v;
        _message = v.malicious
            ? "It's not safe to open"
            : (v.knownSite ? 'Safe to open (known site)' : 'Safe to open');
      });
    } catch (e) {
      setState(() => _message = 'Prediction failed');
    }
  }

  Color _resultColor() =>
      (_lastVerdict?.malicious ?? false) ? Colors.red : Colors.green;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Scan with Camera (Live)')),
      body: Stack(
        children: [
          // ✅ Camera background image
          Positioned.fill(
            child: Image.asset(
              'assets/UIbg_camera.jpg',
              fit: BoxFit.cover,
            ),
          ),

          Column(
            children: [
              Expanded(
                flex: 6,
                child: MobileScanner(
                  controller: cameraController,
                  onDetect: (capture) async {
                    if (_handling) return;
                    if (capture.barcodes.isEmpty) return;
                    final barcode = capture.barcodes.first;
                    final raw = barcode.rawValue ?? barcode.displayValue;
                    if (raw == null) return;
                    _handling = true;
                    await _predictAndSet(raw);
                    await Future.delayed(const Duration(milliseconds: 800));
                    _handling = false;
                  },
                ),
              ),
              Expanded(
                flex: 3,
                child: Container(
                  width: double.infinity,
                  color: Colors.white.withOpacity(0.7),
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      if (_lastUrl != null)
                        Text(
                          _lastUrl!,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            color: _resultColor(),
                            fontSize: 16,
                          ),
                        ),
                      const SizedBox(height: 8),
                      Text(
                        _message,
                        style:
                            const TextStyle(fontSize: 16, color: Colors.black),
                      ),
                      const SizedBox(height: 10),
                      ElevatedButton.icon(
                        onPressed: () => cameraController.toggleTorch(),
                        icon: const Icon(Icons.flash_on),
                        label: const Text('Toggle Torch'),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),

          // ✅ Footer for camera page
          Positioned(
            left: 10,
            bottom: 50,
            child: const Text(
              'Done by Rohan',
              style: TextStyle(
                fontSize: 14,
                color: Colors.black,
                fontWeight: FontWeight.bold,
                fontStyle: FontStyle.italic,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Gallery picker page
class GalleryPickerPage extends StatefulWidget {
  const GalleryPickerPage({super.key});
  @override
  State<GalleryPickerPage> createState() => _GalleryPickerPageState();
}

class _GalleryPickerPageState extends State<GalleryPickerPage> {
  final ImagePicker _picker = ImagePicker();
  final UrlClassifier _classifier = UrlClassifier();
  String? _decoded;
  Verdict? _verdict;
  String _message = 'Pick an image that contains a QR code';

  @override
  void initState() {
    super.initState();
    _loadModel();
  }

  @override
  void dispose() {
    _classifier.close();
    super.dispose();
  }

  Future<void> _loadModel() async {
    try {
      await _classifier.load();
    } catch (e) {
      if (!mounted) return;
      setState(() => _message = 'Model load failed');
    }
  }


  Future<void> _pickAndDecode() async {
    final XFile? file = await _picker.pickImage(source: ImageSource.gallery);
    if (file == null) return;
    setState(() {
      _message = 'Decoding QR...';
      _decoded = null;
      _verdict = null;
    });

    try {
      final String? data = await QrCodeToolsPlugin.decodeFrom(file.path);
      if (data == null) {
        setState(() => _message = 'No QR detected in image');
        return;
      }
      setState(() => _decoded = data);

      if (!_classifier.isLoaded && !isKnownSafeUrl(data)) {
        await _classifier.load();
      }
      final v = _classifier.classify(data);
      setState(() {
        _verdict = v;
        _message = v.malicious
            ? "It's not safe to open"
            : (v.knownSite ? 'Safe to open (known site)' : 'Safe to open');
      });
    } catch (e) {
      setState(() => _message = 'Failed to decode QR from image');
    }
  }

  @override
  Widget build(BuildContext context) {
    final bad = _verdict?.malicious ?? false;
    final color = bad ? Colors.red : Colors.green;
    final italicStyle =
        const TextStyle(fontStyle: FontStyle.italic, color: Colors.white);

    return Scaffold(
      appBar: AppBar(
        title: const Text(
          'QRystal',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        centerTitle: true,
      ),
      body: Stack(
        children: [
          // ✅ Background image
          Positioned.fill(
            child: Image.asset(
              'assets/UIbg_gallery.jpg',
              fit: BoxFit.cover,
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                ElevatedButton.icon(
                  icon: const Icon(Icons.photo_library),
                  label: const Text('Pick image from gallery'),
                  onPressed: _pickAndDecode,
                ),
                const SizedBox(height: 12),
                if (_decoded != null)
                  Card(
                    child: ListTile(
                      title: Text(_decoded ?? ''),
                      subtitle: Text(_verdict == null
                          ? ''
                          : (_verdict!.knownSite
                              ? 'Safe (known site)'
                              : 'Prob: ${(_verdict!.probability * 100).toStringAsFixed(1)}%')),
                      trailing: CircleAvatar(
                        backgroundColor: color,
                        child: Icon(
                          bad ? Icons.warning : Icons.check,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ),
                const SizedBox(height: 12),
                Text(_message, style: italicStyle),
              ],
            ),
          ),
          // ✅ Footer for gallery page
          Positioned(
            left: 10,
            bottom: 50,
            child: const Text(
              'Done by Rohan',
              style: TextStyle(
                fontSize: 14,
                color: Colors.white,
                fontWeight: FontWeight.bold,
                fontStyle: FontStyle.italic,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
