# nextplan.md: QRystal handover and next steps

> **For the AI assistant reading this in a new chat:** you have no memory of earlier sessions. This file is your full context. Read all of it before doing anything, then go to **Section 5 (Next tasks)**. The ML details are in `about.md`, which is Rohan's interview-prep sheet.
>
> **About the owner:** Rohan (GitHub: `Rohan12-stack`) is a student developer. Explain things in plain, simple language with no unexplained jargon. Always **ask before pushing to GitHub, deleting anything, or changing a repo's settings**. Show what you plan to change, then wait for a "yes".

Last updated: 30 Nov 2026

---

## 1. What was done on 30 Nov 2026: QRystal v2.0

### 1.1 New dataset and model
- **Dataset:** "MUD malicious URLs 2026 V2"
  - 632,844 URLs: benign 422k, defacement 95k, phishing 92k, malware 24k
  - In the repo as `data/MUD_malicious_urls_2026_V2.csv.gz` (70 MB). The raw 378 MB CSV is over GitHub's 100 MB limit, so it is gitignored and kept only locally.
  - Labels: benign → 0 (safe), everything else → 1 (malicious).
- **Data leaks found and fixed** (details in `about.md` §2):
  - The raw `url` column leaks the label through the `http://` prefix, so training uses `url_normalized`.
  - Only about 0.5% of benign URLs use https. The char model therefore strips the scheme before encoding.
- **Accuracy journey** (all on the same 126,569 held-out URLs):

| Model | Accuracy |
|---|---|
| Old 9-feature model, trained on about 35 URLs | 50.97% |
| 9 features retrained on MUD, https neutralised | 73.07% |
| 53 hand-made features, neural network | 88.63% |
| 53 hand-made features, gradient boosting (not deployable) | 90.36% |
| **Character-level CNN (deployed)** | **93.62%** (precision 92.33, recall 88.14, F1 90.19) |

- **Char model** (`backend/training/train_char.py` → `model_save/model_char.keras`):
  - Preprocessing: lowercase and trim → strip `http://` or `https://` → strip trailing `/` → each char becomes a number (ASCII 32..126 → 1..95, anything else → 96, padding → 0) → 200 numbers.
  - Layers: Embedding(97, 32) → Conv1D ×3 (128 filters, kernels 3/5/7) → global max-pool → concat → Dense 64 → sigmoid.
  - 89,633 parameters. Took about 1h45m to train on CPU.
- **Known limitation:** on real URLs the model still flags some legit sites as malicious, and misses some fakes.
  - Flagged: amazon.in, wikipedia, irctc, npci, forms.gle, Rohan's github.io.
  - Missed: `amaz0n-giftcard.top`.
  - Cause: the dataset's safe URLs are mostly old news-article links. 93.62% measures fit to this dataset, not the real world.
  - Current mitigation: a **known-safe allowlist** of about 110 domains in both the app and the website, shown as "Safe (known site)". User-content hosts like blogspot, github.io and forms.gle are deliberately excluded.

### 1.2 App v2.0 (`mobile_app/`, version 2.0.0+2)
- **New model and code:**
  - The new model is at `assets/model.tflite` (364 KB). Shared code lives in `lib/classifier.dart`, `url_encoding.dart`, `known_sites.dart` and `link_check.dart`.
  - Camera and gallery screens work as before.
- **Link catcher + bubble:**
  - `LinkCheckActivity` (transparent, so the previous app stays visible) handles three ways in: VIEW http/https links, Share (`SEND text/plain`), and the text-selection menu ("Check with QRystal").
  - The round logo bubble slides in from the side with Safe / Not safe.
  - "Open in browser" forwards to a real browser (`LinkTools.kt`) and never loops back to QRystal. No overlay permission is needed.
  - To catch every link, the user sets QRystal as the **default browser app** (Settings → Apps → Default apps), or picks "Check with QRystal" from "Open with". The home screen has a tip and a settings button.
- **Tests:** 48 `flutter test` tests pass, covering Dart vs Python encoding, the allowlist, and the bubble flow.
- **APK:** `apk build/QRystal-v2.apk` (85 MB), signed with the same debug key as v1, so it installs as an update.
  - Download: https://github.com/Rohan12-stack/QRystal-app/raw/main/apk%20build/QRystal-v2.apk
  - v1 is kept as `apk build/QRystal-app-release.apk`.
- **Not yet tested on a real phone.** Rohan is testing it himself; ask how it went.

### 1.3 Website (`docs/`, https://rohan12-stack.github.io/QRystal-app/)
- **Model:**
  - Now runs the char CNN in plain JavaScript (no ML library). Weights are in `docs/model.json`, format `qrystal-web-v2`, 879 KB.
  - Exported by `backend/training/export_char_web_model.py`. `export_web_model.py` is the legacy v1 exporter; running it would overwrite model.json with the old model.
- **Behaviour:**
  - Same allowlist as the app, about 2 ms per URL.
  - Shows 93.62% accuracy with an "indication, not a guarantee" disclaimer.
  - The APK button points to v2.
- **Parity test:** `python backend/training/test_web_parity.py` (needs `node`). JS vs Keras: max difference 7e-6, 0 label changes; the allowlist is identical to Dart.

### 1.4 Docs
- **`about.md`:** full ML write-up for interviews (preprocessing, model choice, hyperparameters, algorithms, confusion matrix, metrics, accuracy journey, limitations, 14 interview Q&As).
- **Training scripts:** `train_char.py` and `train_mud.py` have section headers (Data Preprocessing … Model Evaluation).

---

## 2. Pipelines and commands (run from the repo root)
- **Python environment:** `venv/` with Python 3.10, `tensorflow==2.18.0`, pandas and scikit-learn. It's gitignored; recreate it with `python -m venv venv` then `venv/Scripts/python.exe -m pip install tensorflow==2.18.0 pandas scikit-learn`. Old envs in the home folder (tf-env, myenv) are broken.
- **Train:** `venv/Scripts/python.exe backend/training/train_char.py` reads the `.csv.gz` by default. About 7 min per epoch, 15 epochs.
- **App model:** `venv/Scripts/python.exe backend/training/convert_char_to_tflite.py`, then copy `model_save/model_char.tflite` → `mobile_app/assets/model.tflite`.
- **Website model:** `venv/Scripts/python.exe backend/training/export_char_web_model.py`, then the parity test above.
- **If preprocessing ever changes**, it must change identically in `train_char.py`, `mobile_app/lib/url_encoding.dart` and `docs/js/qrystal.js`, followed by regenerating `mobile_app/test/fixtures/encode_vectors.json` (`gen_encode_vectors.py`).

### App build facts
- **Toolchain:**
  - Flutter 3.44 is at `D:\flutter`; the Android SDK is at `C:\Users\Rohan B\AppData\Local\Android\Sdk`.
  - Only JDK 21 is installed (Android Studio's `jbr`). Before building: `export JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"`.
  - Then: `cd mobile_app && flutter test && flutter build apk --release` → `mobile_app/build/app/outputs/flutter-apk/app-release.apk` (about 5 min).
- **JDK 21 fix:** `mobile_app/android/build.gradle.kts` makes each plugin's Kotlin JVM target match its Java target. Without it, `tflite_flutter` fails ("Inconsistent JVM-target compatibility").
- **Build warnings to fix eventually:** Kotlin 2.1.0 should go to at least 2.2.20; the app should migrate to "Built-in Kotlin". The `mobile_scanner` and `qr_code_tools` plugins apply KGP (the Kotlin Gradle plugin), which future Flutter versions will reject.
- **Signing and ID:** the release is signed with the debug key; `applicationId` is `com.example.mobile_app`.
- **Emulators:** the AVDs exist (Pixel_9, Medium_Phone_API_36.1), but their system images were deleted, and `cmdline-tools` isn't installed. Device testing needs Rohan's phone over USB debugging, or about 2 GB of downloads (put them on D:, since C: is 86% full).

---

## 3. Repo layout
```
QRystal-app/
├── about.md                           ← ML write-up for interviews
├── apk build/QRystal-v2.apk           ← current app (v1 APK kept alongside)
├── backend/training/                  ← train_char.py (final), train_mud.py, train_model.py (old),
│                                        convert_char_to_tflite.py, export_char_web_model.py,
│                                        test_web_parity.py/.js, prepare_dataset.py, test.py
├── data/MUD_malicious_urls_2026_V2.csv.gz
├── docs/                              ← website (GitHub Pages)
├── mobile_app/                        ← Flutter app (lib/, android/, assets/, test/)
├── model_save/                        ← model_char.keras/.tflite (+ metrics), older models
├── resources/, test/Real, test/Spam   ← README images, sample QR images
└── nextplan.md                        ← this file
```

## 4. Other context
- **Rohan's setup:** Windows, with VS Code + Claude Code, PowerShell and Git Bash. The `gh` CLI is **not** installed; pushing works through saved Git credentials and goes to `main`. GitHub warns about files over 50 MB (the dataset and APK), but under 100 MB is allowed.
- **Portfolio:**
  - Repo: https://github.com/Rohan12-stack/Achievements (GitHub Pages).
  - Its QRystal page, `qrystal.html`, **still links to the v1 APK and describes the old model.**
- **Hosting:** Rohan wants hosting that never sleeps (hence GitHub Pages).

---

## 5. Next tasks (ask Rohan which first)
1. **Phone test feedback.** Ask how v2 behaved on his phone: install over v1, camera and gallery scans, setting QRystal as the default browser app, the bubble after scanning with Google Lens or another scanner, and the Share and text-selection paths. Fix any issues, rebuild and re-upload the APK.
2. **Update the portfolio** (`qrystal.html` in the Achievements repo): v2 APK link, 93.62% accuracy, the link-bubble feature, and the live website link.
3. **Reduce real-world false alarms:**
   - Add popular real sites as extra safe training examples and retrain. The Tranco top-sites list is free for research; use about 100k homepages plus common paths.
   - Then re-export the model to TFLite and JS, rerun the parity tests and rebuild.
   - Expect test accuracy to stay around 92–93%, with far fewer false alarms on sites like amazon.in.
4. **Housekeeping:** Kotlin ≥ 2.2.20 and Built-in Kotlin migration; a real release keystore and applicationId (would need an uninstall of v1, so check with Rohan); optionally Git LFS for large files.
