# nextplan.md: QRystal handover and next steps

> **For the AI assistant reading this in a new chat:** you have no memory of earlier sessions. This file is your full context. Read all of it before doing anything. Then go to **Section 4 (Tomorrow's task)** and follow it.
>
> **About the owner:** Rohan (GitHub: `Rohan12-stack`) is a student developer. Explain things in plain, simple language with no unexplained jargon. Always **ask before pushing to GitHub, deleting anything, or changing a repo's settings**. Show what you plan to change, then wait for a "yes".

Last updated: 28 Nov 2026

---

## 1. What was done in the last session (27–28 Nov 2026)

### 1.1 Digital portfolio ("Achievements" site)
- **Repo:** https://github.com/Rohan12-stack/Achievements (branch `main`)
- **Live site:** https://rohan12-stack.github.io/Achievements/
- **Hosting:** GitHub Pages, which is free and never goes to sleep. Pushing to `main` updates the live site in about 1–2 minutes.
- **Built from:** the BootstrapMade "Gp" template (plain HTML/CSS/JS). Main files are `index.html`, `assets/js/main.js` and `assets/css/main.css`. Each project has its own page: `skrypt.html`, `qrystal.html`, `warzone.html`, `campusview.html`, `chatlens.html`.
- **Home page sections:** a certificates grid (`#certi`, isotope masonry filter) and the Projects section (`#projects`).

What changed, all pushed and live:
1. **Projects section not appearing on first load (fixed).** The AOS fade-in animation only started after every image had downloaded (about 30 MB), so the Projects cards stayed invisible until the page was refreshed. Now AOS starts straight away, and `AOS.refresh()` runs after the isotope grid finishes its layout.
2. **Images shrunk.** All images under `assets/img` were scaled down to at most 1920 px on the longest side and saved as JPEG at quality 80. The total went from 23.3 MB to 8.7 MB, and file names are unchanged.
3. **Back button.** The top-left "BACK." link on every project page now returns to the Projects section instead of the top of the page.
   - The link points to `index.html#projects` and has the class `back-to-projects`.
   - If the visitor came from the home page, `main.js` uses `history.back()`, so the exact scroll position is restored.
4. **Skrypt project added.** It's the first card in the Projects section and has its own page, `skrypt.html` (Skrypt is a smart library management system).
   - The **skrypt GitHub repo was made PRIVATE** and the file `slms_summary.md` was deleted from it, because it exposed database names and default passwords.
   - Because the repo is private, the "GitHub repository" link on `skrypt.html` now shows "not found" to visitors. It was left as it is on purpose; ask Rohan before changing it.
   - **Still to do (Rohan):** change the default librarian and student passwords in Skrypt. The deleted file is still in the repo's git history, so do this before ever making the repo public again.

### 1.2 QRystal app (this repo)
- **APK found.** The lost APK was recovered from Rohan's pendrive (`E:\QR_Detection\mobile_app\build\app\outputs\flutter-apk\app-release.apk`, built 26 Oct 2025).
- **APK uploaded.** It's in this repo as `apk build/QRystal-app-release.apk` (82.5 MB, release build).
  - Direct download link: https://github.com/Rohan12-stack/QRystal-app/raw/main/apk%20build/QRystal-app-release.apk
  - A local copy is also at `C:\Users\Rohan B\Downloads\QRystal-app-release.apk`.
- **The old Google Drive APK link is dead (HTTP 404).** It appears in two places:
  - the `README.md` of this repo
  - the portfolio's `qrystal.html`

  Both should be changed to the direct download link above. **Not done yet; ask Rohan first.**
- **Missing files restored from the pendrive.** GitHub had an older version of the app (uploaded 26 Oct 2025 at 09:57). The pendrive had the final version that the APK was built from. These were pushed:
  - `mobile_app/lib/main.dart`: the final UI, with a background image on each screen
  - `mobile_app/pubspec.yaml`: now lists the three background images as assets
  - `mobile_app/assets/UIbg.jpg`, `UIbg_camera.jpg` and `UIbg_gallery.jpg` (without these the app would not build)
  - `url_spam.csv`: an extra dataset of 11 MB, columns `url,is_spam` (True/False); not used by the current training scripts
  - the `.gitignore` files, `.gitattributes` and `mobile_app/.metadata`
  - The root `README.md` was NOT replaced, because GitHub's version is newer.
- **Pendrive copy:** `E:\QR_Detection` is the original project folder. It is not a git repo, just a copy of the files.

---

## 2. QRystal: complete project details

### 2.1 What it is
QRystal is an Android app (built with Flutter) that **scans a QR code, reads the URL inside it, and classifies the URL as Safe or Malicious** (phishing, scam and so on). The classifier is a small neural network that runs **on the device and offline** using TensorFlow Lite.

### 2.2 Features in the current app (`mobile_app/lib/main.dart`)
- **Home screen:** title "QRystal", the tagline "Detect malicious URLs from QR codes", a "Scan QR Code" button, a background image (`assets/UIbg.jpg`) and the footer "Done by Rohan". The button opens a choice:
  - **Use Camera:** live scanning with the `mobile_scanner` package. The scanned URL is shown in green (safe) or red (unsafe), with the message "Safe to open" or "It's not safe to open". There's a torch toggle, and the background is `assets/UIbg_camera.jpg`.
  - **Upload from Gallery:** pick an image with `image_picker` and decode the QR in it with `qr_code_tools`. The result card shows the URL, the probability as a percentage and a ✓ or ⚠ icon. The background is `assets/UIbg_gallery.jpg`.
- **Threshold:** a model output of **0.5 or more means malicious**; below 0.5 means safe.

### 2.3 The ML model: the most important part for the website
**Input: exactly 9 numeric features, in this order.** They're extracted from the URL by both the Python training code (`backend/training/train_model.py` → `featureExtraction`) and the Dart app code (`_extractFeatures`):

| # | Feature | How it's computed |
|---|---|---|
| 1 | domain_length | length of the host / netloc |
| 2 | have_ip | 1 if the host is an IPv4 address, else 0 |
| 3 | have_at | 1 if `@` appears anywhere in the URL |
| 4 | url_length | length of the full URL string |
| 5 | url_depth | number of non-empty segments when the path is split on `/` |
| 6 | redirection | 1 if the *path* contains `//` |
| 7 | https_domain | 1 if the scheme is exactly `https` |
| 8 | tiny_url | 1 if the host contains `tinyurl` or `bit.ly` |
| 9 | prefix_suffix | 1 if the host contains `-` |

**Model (Keras Sequential):**
```
Input(9) → BatchNorm → Dense(32, relu) → Dropout(0.2) → BatchNorm → Dense(16, relu) → Dropout(0.2) → BatchNorm → Dense(8, relu) → Dense(1, sigmoid)
```
- Training: Adam optimiser (learning rate 0.001 with exponential decay), binary cross-entropy loss, 50 epochs, batch size 64, 80/20 train/test split (`random_state=42`).
- Model files:
  - `model_save/model.keras`: the full Keras model; use this for a Python backend or for converting to TF.js
  - `model_save/model.tflite` and `mobile_app/assets/model.tflite`: the TFLite version, about 7 KB
- **The features are NOT normalised before going into the model.** The BatchNorm layers handle the scaling. A website must feed the same 9 raw numbers, in the same order.

### 2.4 Training pipeline (`backend/training/`, run from the repo root)
1. `prepare_dataset.py` reads `data/your_real_data.csv` (`url,label`).
   - Rows with no label get one guessed by simple rules: suspicious keywords such as login/verify/bank/free, IP addresses, and suspicious TLDs (.tk .gq .xyz .ru .biz .cc .pw .info).
   - It writes `data/combined_dataset.csv`.
2. `train_model.py` trains the model and saves `model_save/model.keras`. It prints accuracy, precision, recall and F1.
3. `convert_to_tflite.py` converts it to `model_save/model.tflite` (with default optimisations).
4. `test.py` runs the model on 20 sample URLs (10 safe-looking and 10 phishing-looking) and prints each probability.
- Python packages are listed in `requirements.txt` (`tensorflow==2.18.0`, `pandas`, `scikit-learn`, `tldextract` and others).
- **Known weaknesses:** the dataset is small, and it's labelled partly by those rules. 9 structural features can't detect a phishing site on a clean-looking domain. The website should say that results are an *indication*, not a guarantee.

### 2.5 Repo layout
```
QRystal-app/
├── apk build/QRystal-app-release.apk   ← installable app
├── backend/training/                   ← Python ML pipeline (see 2.4)
├── data/                               ← combined_dataset.csv, your_real_data.csv
├── model_save/                         ← model.keras, model.tflite
├── mobile_app/                         ← Flutter app (lib/main.dart, assets/, android/ ...)
├── resources/                          ← logo.jpeg, UI.jpg, result screenshots (used by README)
├── test/Real, test/Spam                ← sample QR images (safe / spam)
├── url_spam.csv                        ← extra dataset (url,is_spam)
├── requirements.txt, README.md, LICENSE
└── nextplan.md                         ← this file
```

### 2.6 Mobile build facts
- **Toolchain:**
  - Flutter: Dart SDK >=3.0.0 <4.0.0; the app's `pubspec.yaml` name is `qrystal`, version 1.0.0+1
  - Android build: AGP 8.6.1, Kotlin 2.1.0, Gradle 8.12, and Java 17 is needed
  - `applicationId` is `com.example.mobile_app`
  - The release build is signed with the debug key, so no keystore is needed
- **Packages:** `mobile_scanner ^7.1.2`, `tflite_flutter ^0.11.0`, `image_picker ^1.2.0`, `qr_code_tools ^0.2.0`
- **On Rohan's PC:** Flutter is at `D:\flutter` and the Android SDK is at `C:\Users\Rohan B\AppData\Local\Android\Sdk`. The default `java` on PATH is Java 8, which is too old; use the JDK that comes with Android Studio.
- **Rebuild:**
  ```
  cd mobile_app
  flutter pub get
  flutter build apk --release
  ```
  The output appears at `mobile_app/build/app/outputs/flutter-apk/app-release.apk`.

---

## 3. Other context
- Rohan works on **Windows**. VS Code with Claude Code, PowerShell and Git Bash are available; the `gh` CLI is **not** installed. Pushing to GitHub works through the saved Git credentials.
- **The portfolio page for QRystal is `qrystal.html`** in the Achievements repo. Once the website exists, it should link to it as a "Live Demo".
- **Rohan wants hosting that never sleeps.** Clicking the link should open the site instantly every time. Keep this in mind when choosing a platform.

---

## 4. Tomorrow's task: QRystal as a website, then deploy it

### 4.1 Prompt to paste into the new chat
> I'm Rohan. Read `nextplan.md` in https://github.com/Rohan12-stack/QRystal-app first; it has the full context. Today I want to turn QRystal into a **website** where anyone can check whether a QR code / URL is safe, then deploy it so it has a public link that **never goes to sleep**. Before writing code, discuss the hosting options with me (Section 4.2) and recommend one. Then build it step by step, test it locally, show me, and only push or deploy after I say yes. Finally, update the QRystal README and my portfolio's `qrystal.html` with the live link and the new APK download link.

### 4.2 Decisions to discuss with Rohan first
**Where the model runs and where it's hosted.** Rohan wants a link that never sleeps:

| Option | How it works | Sleeps? | Notes |
|---|---|---|---|
| **A. All in the browser (recommended to discuss first)** | Convert `model.keras` to **TensorFlow.js**; it's tiny. Reproduce the 9-feature extraction in JavaScript. Decode QR codes in the browser with `html5-qrcode` or `jsQR` (camera and image upload). Fully static site. | **Never**, on GitHub Pages / Netlify / Vercel / Cloudflare Pages | Free, instant, works offline once loaded, same privacy story as the app (the URL never leaves the device). The same feature code must match the Python/Dart versions exactly. |
| B. Python backend (Flask/FastAPI + TensorFlow or tflite-runtime) on **Render** | The browser sends the URL to an API that runs the model | **Yes, on Render's free plan** (sleeps after about 15 min idle; the first visit then takes 30–60 s) | Only "never sleeps" on a paid plan, or with an outside pinger (unreliable, may break the host's terms). TensorFlow is heavy for free instances. |
| C. Hybrid | Static front-end (option A) plus an optional backend later | Front-end never sleeps | Good if server features are wanted later (history, reporting, an extra check against a blocklist API). |

Mention that Render's free plan sleeps. That conflicts with Rohan's "never sleep" requirement, so explain the trade-off before choosing.

### 4.3 Suggested website scope (confirm with Rohan)
1. Landing page in QRystal style: name, tagline "Detect malicious URLs from QR codes", logo `resources/logo.jpeg`, and "Done by Rohan".
2. Three ways to check:
   - **scan with the camera**
   - **upload a QR image**
   - **paste a URL**
3. Result card:
   - the decoded URL, shown as text only and never auto-opened
   - Safe / Not safe, in green or red, with the probability as a percentage
   - a short note listing which of the 9 signals triggered (for example "uses IP address", "contains @", "URL shortener")
   - a disclaimer that the result is an indication only
4. A "Download the Android app" button that uses the direct APK link in Section 1.2.
5. Works well on phones (mobile-first), and on HTTPS, which browsers require for camera access.
6. Keep it in this repo, for example in a new `web/` folder. If GitHub Pages is chosen, serve it from there or from a `gh-pages` branch.

### 4.4 Checks before calling it done
- **Feature parity:** for the 20 URLs in `backend/training/test.py`, the website's probabilities must match the Python model to about 3 decimal places.
- **Test images:** `test/Real/*.jpg` should come out Safe and `test/Spam/*.jpg` should come out Not safe, or note any mismatch honestly.
- **Live link:** it loads from a private/incognito window, the camera works on a phone, and there are no console errors.
- **Link updates, after Rohan approves:**
  - `README.md` gets the new APK link and the website link, replacing the dead Google Drive link
  - the portfolio's `qrystal.html` (Achievements repo) gets a "Live Demo" link and the new APK link
