// lib/classifier.dart
//
// One shared URL classifier for every screen (camera, gallery, link bubble):
// known-safe allowlist first, then the character-level CNN
// (assets/model.tflite, input int32 [1, 200], output float32 [1, 1]).
import 'package:tflite_flutter/tflite_flutter.dart';

import 'known_sites.dart';
import 'url_encoding.dart';

export 'known_sites.dart' show isKnownSafeUrl;
export 'url_encoding.dart' show encodeUrl, preprocessUrl, extractFirstUrl;

/// Model output >= this means malicious.
const double threshold = 0.5;

class Verdict {
  final String url;

  /// Model probability of "malicious" (0 for allowlisted sites).
  final double probability;

  /// True if the host is on the known-safe allowlist (model not used).
  final bool knownSite;

  const Verdict(this.url, this.probability, {this.knownSite = false});

  bool get malicious => !knownSite && probability >= threshold;

  String get label =>
      knownSite ? 'Safe (known site)' : (malicious ? 'Not safe' : 'Safe');

  /// Text like "12.3% risk" or "known site".
  String get scoreText => knownSite
      ? 'known site'
      : '${(probability * 100).toStringAsFixed(1)}% risk';
}

class UrlClassifier {
  Interpreter? _interpreter;

  bool get isLoaded => _interpreter != null;

  Future<void> load() async {
    _interpreter ??= await Interpreter.fromAsset('assets/model.tflite');
  }

  /// Classify [url]. Throws if the model is not loaded and the URL is not
  /// on the allowlist.
  Verdict classify(String url) {
    if (isKnownSafeUrl(url)) return Verdict(url, 0, knownSite: true);
    final interp = _interpreter;
    if (interp == null) throw StateError('Model not loaded');
    final input = [encodeUrl(url)];
    final output = [
      [0.0]
    ];
    interp.run(input, output);
    return Verdict(url, output[0][0]);
  }

  void close() {
    _interpreter?.close();
    _interpreter = null;
  }
}
