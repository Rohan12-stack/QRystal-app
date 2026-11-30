# QRystal: how the ML model works

QRystal scans a QR code, reads the URL inside it, and says whether the URL is **Safe** or **Malicious**. The model runs **on the device and offline**, so the URL never leaves the phone or browser.

This file explains the **final model**, a character-level CNN, and how it got there. Use it to revise before interviews.

- Training code: `backend/training/train_char.py`
- Saved model: `model_save/model_char.keras`
- Saved scores: `model_save/model_char_metrics.json`

---

## 1. Summary

| Item | Value |
|---|---|
| Task | Binary classification (two classes): safe (0) or malicious (1) |
| Dataset | MUD malicious URLs 2026 V2, 632,844 URLs |
| Final model | Character-level CNN (convolutional neural network) |
| Trainable parameters | **89,633** |
| Test set | 126,569 URLs, never seen in training |
| Accuracy | **93.62%** (the always-"safe" baseline gets 66.7%) |
| Precision / Recall / F1 | 92.33% / 88.14% / 90.19% |
| Runs on | Android (TFLite) and the website (plain JavaScript). The website/app switch to this model is still in progress. |

---

## 2. Dataset

- **File:** `data/MUD_malicious_urls_2026_V2.csv` (378 MB, 632,844 URLs, 98 columns, no duplicate URLs).
- **Columns used:** only `url_normalized` (the URL) and `class_label` (its category). The other 96 columns are ignored.

| Class | Count | Binary label |
|---|---|---|
| benign (harmless) | 422,241 | 0 = safe |
| defacement (hacked site with changed content) | 95,285 | 1 = malicious |
| phishing (fake site that steals logins) | 91,741 | 1 = malicious |
| malware (site that serves harmful software) | 23,577 | 1 = malicious |

- About **66.7% safe and 33.3% malicious**, so the data is **imbalanced** (one class is much bigger).
- **Baseline:** a "model" that always says "safe" already scores 66.7% accuracy. Any real model has to beat that, which is why precision, recall and F1 matter more than accuracy alone.

### Data leakage we found and fixed
**Data leakage** means the model learns a shortcut that exists in the dataset but not in real life, so the test score looks great while real use fails.

| # | Problem | Fix |
|---|---|---|
| 1 | In the raw `url` column, 92% of benign URLs have no `http://`, but 100% of defacement URLs do. The model learns "has a scheme = bad". | Use the `url_normalized` column, where every URL has a scheme, just like a scanned QR code. |
| 2 | Only about 0.5% of benign URLs use `https`. A model learned "https = malicious" and flagged google.com, amazon and wikipedia at about 100%. | 9-feature model: the https feature was set to random values during training, so it carried no signal. Char model: the leading `http://` or `https://` is removed before encoding. |

---

## 3. Data preprocessing (char model)

The same steps must run in Python (training), Dart (app) and JavaScript (website). If they differ even slightly, the app gives different answers from the trained model.

1. **Lowercase and trim spaces.** `"  HTTP://Site.COM "` becomes `"http://site.com"`.
2. **Remove a leading `https://` or `http://`.** This fixes the https leak.
3. **Remove trailing `/` characters.** `site.com/` and `site.com` become the same.
4. **Turn each character into a number (an integer id):**
   - printable ASCII (codes 32 to 126) becomes 1 to 95 (code minus 31)
   - any other character, such as `ü`, becomes 96
   - 0 is kept for padding
5. **Fix the length at 200 (MAX_LEN).** Longer URLs are cut. Shorter ones are padded with 0 at the end.

Example: `https://www.Google.com/` becomes `www.google.com`, then `[88, 88, 88, 15, 72, 80, 80, ...]`, then 0 up to 200 numbers.

Labels: `benign` becomes 0 and every other class becomes 1.

---

## 4. Feature engineering and selection

- **Feature engineering** means turning raw data into useful numbers for a model.
- Earlier versions used **hand-made features**: first 9 (URL length, has IP, has `@` and so on), then 53.
- The final model uses **no hand-made features**. Its only input is the list of character ids. The model learns its own features: the **embedding** and **convolution** layers find useful patterns such as `paypa1`, `.tk/`, `login-verify` or an IP address.
- **Why that's better:** there's no feature-selection guesswork, it picks up patterns we never thought of, and the preprocessing is short enough to copy exactly into Dart and JS. With 53 features, each one had to match exactly in three languages.

---

## 5. Train / validation / test split

| Set | How | Size | Used for |
|---|---|---|---|
| Test | 20% of all data, **stratified**, `random_state=42` | 126,569 | Final scores only, never trained on |
| Validation | 10% of the remaining 80%, stratified, `random_state=42` | ~50,600 | Early stopping and LR schedule |
| Train | the rest | ~455,600 | Learning the weights |

- **Stratified** means every split keeps the same safe/malicious ratio (about 67/33).
- Every experiment in the journey (Section 9) used **the same test split**, so the comparisons are fair.
- The random seed is 42 everywhere (TensorFlow, numpy and the splits), so a rerun gives the same splits.

---

## 6. Model selection: character-level CNN

### Architecture

```
Input: 200 integer ids
  -> Embedding(97 -> 32)           each id becomes a 32-number vector
  -> 3 parallel branches:
       Conv1D(128 filters, kernel 3, ReLU) -> GlobalMaxPooling1D -> 128
       Conv1D(128 filters, kernel 5, ReLU) -> GlobalMaxPooling1D -> 128
       Conv1D(128 filters, kernel 7, ReLU) -> GlobalMaxPooling1D -> 128
  -> Concatenate                   384
  -> Dropout 0.3
  -> Dense 64, ReLU
  -> Dropout 0.2
  -> Dense 1, sigmoid              probability of "malicious" (0 to 1)
```

What each part means, in plain words:
- **Embedding:** a lookup table that gives each character a learned vector, so similar characters can end up with similar vectors.
- **Conv1D (1-D convolution):** a small window that slides along the URL and fires when it sees a learned pattern. Kernel 3, 5 or 7 is the window width in characters, so one model sees short, medium and longer patterns.
- **ReLU:** an activation that keeps positive values and turns negatives into 0.
- **GlobalMaxPooling1D:** for each filter, keep only its strongest match anywhere in the URL. This answers "did this pattern appear?", wherever it was.
- **Dropout:** randomly switches off some neurons during training to reduce **overfitting** (memorising the training data instead of learning general rules).
- **Sigmoid:** squashes the output into a probability between 0 and 1.

### Layer shapes and parameters (from `model.summary()`)

| Layer | Output shape | Parameters | How it's counted |
|---|---|---|---|
| Input (`chars`) | (200) | 0 | |
| Embedding | (200, 32) | 3,104 | 97 x 32 |
| Conv1D k=3 | (200, 128) | 12,416 | 3 x 32 x 128 + 128 |
| Conv1D k=5 | (200, 128) | 20,608 | 5 x 32 x 128 + 128 |
| Conv1D k=7 | (200, 128) | 28,800 | 7 x 32 x 128 + 128 |
| 3 x GlobalMaxPooling1D | (128) each | 0 | |
| Concatenate | (384) | 0 | |
| Dropout 0.3 | (384) | 0 | |
| Dense 64 | (64) | 24,640 | 384 x 64 + 64 |
| Dropout 0.2 | (64) | 0 | |
| Dense 1 | (1) | 65 | 64 + 1 |
| **Total trainable** | | **89,633** | non-trainable: 0 |

The saved `.keras` file also stores 179,268 Adam optimiser values (about 2 per weight). Keras shows "Total params: 268,901" because it counts those too. The model itself has **89,633** weights, about 350 KB as float32.

### Why this model (vs. what we tried)
- **Most accurate:** 93.62% against 90.36% for the best hand-feature model.
- **Learns its own features,** so there's no hand-made feature list to maintain.
- **Easy to deploy:** the preprocessing is about 10 lines and matches exactly in Python, Dart and JS. The 53-feature version had a high risk of the three copies not matching.
- **Small and fast:** 89,633 weights, so it fits on a phone and runs offline in milliseconds.
- **Converts to TFLite.** Gradient boosting, the runner-up, does not convert easily to TFLite or plain JS.

---

## 7. Algorithms used

| Algorithm | Role |
|---|---|
| **Convolutional neural network (1-D)** | The classifier |
| **Backpropagation** | Works out how much each weight caused the error |
| **Adam optimiser** | Gradient descent with a separate adaptive step size for each weight |
| **Binary cross-entropy loss** | The error measure for yes/no problems. It punishes confident wrong answers heavily. |
| **Mini-batch training** | Updates the weights after every 512 URLs, not after one URL or the whole dataset |
| **Dropout** | Regularisation (anti-overfitting) |
| **Early stopping** | Stops when validation loss stops improving and keeps the best weights |
| **ReduceLROnPlateau** | Halves the learning rate when validation loss stalls |
| **Stratified train/test split** | Keeps the class ratio the same in every split |
| Also tried: **MLP** (plain fully connected neural network), **HistGradientBoosting** (a fast tree-ensemble method that adds many small decision trees one after another, each fixing the last one's mistakes) | Earlier experiments |

---

## 8. Hyperparameters and training

A **hyperparameter** is a setting chosen by us, not learned by the model. They're all in one block at the top of `train_char.py`.

| Hyperparameter | Value |
|---|---|
| MAX_LEN | 200 characters |
| Vocabulary size | 97 |
| Embedding size | 32 |
| Conv filters / kernels | 128 per branch / 3, 5, 7 |
| Dense units | 64 |
| Dropout | 0.3 and 0.2 |
| Optimiser | Adam, learning rate 1e-3 |
| Loss | binary cross-entropy |
| Batch size | 512 |
| Max epochs | 15 (an **epoch** is one full pass over the training data) |
| EarlyStopping | watches val_loss, patience 3, restores the best weights |
| ReduceLROnPlateau | watches val_loss, factor 0.5, patience 1 |
| Decision threshold | 0.5 (a probability of 0.5 or more means malicious) |
| Seed | 42 |

**Tuning:** the values were chosen by hand, with no grid search. Two settings adjusted themselves while training:
- **Learning-rate schedule:** 1e-3, then 5e-4 (epoch 10), 2.5e-4 (epoch 12) and 1.25e-4 (epoch 14). Smaller steps fine-tune the weights near the end.
- **Early stopping** did not trigger. Validation loss kept improving, so all 15 epochs ran.

**Training run:** the best val_loss was **0.1554** with val_accuracy **0.9366**, both at epoch 15. Training ran on a CPU at about 6.5 to 8 minutes per epoch, about 1 h 45 min in total.

---

## 9. Model evaluation

### Final test results (126,569 unseen URLs, threshold 0.5)

| Metric | Value | Meaning |
|---|---|---|
| **Accuracy** | **93.62%** | Share of all URLs classified correctly |
| **Precision** | **92.33%** | When it says "malicious", it's right 92% of the time |
| **Recall** | **88.14%** | It catches 88% of all malicious URLs |
| **F1** | **90.19%** | Harmonic mean (a balanced average) of precision and recall |

### Confusion matrix

|  | Predicted safe | Predicted malicious |
|---|---|---|
| **Actually safe** (84,448) | **TN = 81,365** | **FP = 3,083** |
| **Actually malicious** (42,121) | **FN = 4,994** | **TP = 37,127** |

What each cell means:
- **TN (true negative), 81,365:** safe URLs correctly called safe.
- **FP (false positive), 3,083:** safe URLs wrongly flagged as malicious, a false alarm. That's 3.65% of safe URLs.
- **FN (false negative), 4,994:** malicious URLs the model missed and called safe. **This is the dangerous error** for a security app.
- **TP (true positive), 37,127:** malicious URLs correctly caught.

The metrics come straight from these cells:
- Accuracy = (TN + TP) / total = 118,492 / 126,569 = 93.62%
- Precision = TP / (TP + FP) = 37,127 / 40,210 = 92.33%
- Recall = TP / (TP + FN) = 37,127 / 42,121 = 88.14%

### Share flagged malicious, per original class

| Class | Flagged malicious | Comment |
|---|---|---|
| benign | 3.65% | the false-alarm rate |
| defacement | 99.26% | almost all caught |
| malware | 96.84% | almost all caught |
| phishing | 74.31% | the weak spot: phishing URLs often look clean |

### Accuracy journey (everything we did to raise accuracy)
All rows were scored on the **same 126,569-URL test set**.

| # | Step | Accuracy | Precision | Recall | F1 | What we learned |
|---|---|---|---|---|---|---|
| 1 | Old deployed model: 9 hand-made features, Keras MLP, trained on about 35 URLs (`data/combined_dataset.csv`) | 50.97% | 33.68% | 48.82% | 39.86% | Worse than always saying "safe", so it's basically guessing. Far too little data. |
| 2 | Same 9 features retrained on MUD (raw https) | 74.81% | | | | Big jump from more data, but it flagged google/amazon (the https leak). **Rejected.** |
| 3 | 9 features, https neutralised (`train_mud.py`) | 73.07% | 68.04% | 35.98% | 47.07% | Honest but plateaued, so **the features were the bottleneck**. |
| 4 | Same 8 features, HistGradientBoosting | 79.85% | | | | A different model type helps a little. |
| 5 | **53 hand-made lexical features**, gradient boosting | 90.36% | 89.51% | 80.47% | | Richer features were the big win, but hard to deploy to TFLite/JS. |
| 6 | 53 features, neural network (Normalization, 128, 64, 32, 1) | 88.63% | 87.57% | 76.73% | | Deployable, slightly weaker. |
| 7 | **Character-level CNN (chosen)** | **93.62%** | **92.33%** | **88.14%** | **90.19%** | Learns patterns itself, simple preprocessing, converts to TFLite. |

The **53 features** (step 5–6) were: the old 8, plus path length, query length, subdomain count, query-parameter count, port, digit counts (URL and host), counts of `-` `.` `=` `_` `%` `~` `+`, URL and host **entropy** (how random the characters look), suspicious TLD, TLD length, punycode, `www`, longest token, digit ratio, a file-extension flag, and 22 keyword flags (login, verify, bank, paypal, .exe, .apk and others).

**Methods that raised accuracy, in short:**
1. **More, better data:** about 35 URLs became 632,844 real labelled URLs.
2. **Removing data leaks:** used `url_normalized` and neutralised or stripped https. The score went *down* slightly, but the model became honest.
3. **Better features:** 9 features, then 53.
4. **Better model type:** MLP, then gradient boosting, then a CNN that learns its own features.
5. **Training tricks:** dropout, early stopping, LR halving and a validation set.

---

## 10. Deployment

| Where | How |
|---|---|
| **Android app** (Flutter, v2.0) | The Keras model is converted to **TFLite** (TensorFlow Lite, a small format for phones; `backend/training/convert_char_to_tflite.py`, 364 KB, float32) and run with `tflite_flutter`. The Dart code (`mobile_app/lib/url_encoding.dart`) repeats the 5 preprocessing steps and builds the 200-integer input. Works offline. |
| **Website** (`docs/`, GitHub Pages) | No TensorFlow in the browser. Model weights are exported to `docs/model.json` (`backend/training/export_char_web_model.py`, format `qrystal-web-v2`, 879 KB), and plain JavaScript does the maths layer by layer (about 2 ms per URL). Fully static, so it never sleeps, and the URL never leaves the browser. |

Both the app and the website check a small **known-safe list** of about 110 well-known domains first, shown as "Safe (known site)", and only then ask the model. This cuts false alarms on sites like amazon.in and irctc.co.in (see section 11). Hosts where anyone can publish (blogspot, github.io, forms.gle and so on) are deliberately left off the list.

**Parity (checked):** Python, Dart and JS must turn a URL into exactly the same 200 numbers and give the same probability.
- **TFLite vs Keras:** on 504 URLs the largest difference was 4e-7, and no Safe/Not-safe label changed.
- **JS vs Keras:** on 670 URLs the largest difference was 7e-6, with 0 label changes (`backend/training/test_web_parity.py`).
- **Dart vs Python encoding:** 39 of 39 test vectors identical (`mobile_app/test/encode_test.dart`).

**Why parity matters:** if one platform trims or lowercases a URL even slightly differently, the model receives different input and gives a different answer, with no error to warn you.

---

## 11. Known limitations (be honest about these)

The 93.62% shows how well the model **fits this dataset**. It is **not** a guaranteed real-world accuracy.

Spot test on real URLs:

| Result | URLs |
|---|---|
| Correctly safe | google, youtube, instagram, hdfcbank, github.com |
| Correctly caught | IP-address login, PayPal on `.tk`, SBI-KYC on `.xyz`, `.ml` prize scam, malware download, `@` redirect trick |
| **Wrongly flagged (false alarm)** | amazon.in (0.78), en.wikipedia.org (0.59), irctc.co.in (0.56), upi.npci.org.in (0.73), forms.gle (0.999), rohan12-stack.github.io (0.996) |
| **Missed** | amaz0n-giftcard.top (0.29) |

- **Cause:** the dataset's benign URLs are mostly old article links from a narrow set of sites. Short homepages, Indian sites and link shorteners look "unusual" to the model.
- **Phishing recall is only 74%:** phishing on a clean-looking domain is hard to spot from the URL text alone.
- **URL only:** the model doesn't visit the page or check blocklists or domain age.
- **Planned fixes:**
  - add popular real sites (the **Tranco** top-sites list) as extra safe examples and retrain
  - add a known-safe **allowlist** in the app
- The app and website should present the result as **an indication, not a guarantee**.

---

## 12. Likely interview questions

**Q: What does the model do?**
It's binary classification of a URL as safe or malicious. A character-level CNN reads the URL as up to 200 character ids and outputs a probability. A probability of 0.5 or more means malicious.

**Q: Why a character-level CNN and not hand-made features?**
It learns its own patterns and beat the best feature model (93.62% vs 90.36%). Its preprocessing is trivial to copy exactly into Dart and JS, and it converts to TFLite for on-device use.

**Q: Why three kernel sizes?**
3, 5 and 7 characters let the model see short tokens (`.tk`), medium ones (`login`) and longer ones (`paypal-`) in parallel.

**Q: Why global max pooling?**
It asks whether a pattern appeared anywhere in the URL. Position doesn't matter, and the output size stays fixed.

**Q: How many parameters?**
89,633 trainable. About half are in the three Conv1D layers (61,824) and the rest are mostly in Dense 64 (24,640).

**Q: Accuracy is 93.6%. Is that good?**
The baseline is 66.7%, because two-thirds of the URLs are safe. So I also report precision (92.3%), recall (88.1%) and F1 (90.2%).

**Q: Which error matters more?**
False negatives, because a missed malicious URL can hurt the user. There were 4,994 of them. False positives (3,083) are annoying but safe. Lowering the threshold would raise recall at the cost of precision.

**Q: What is data leakage, and did you have any?**
It's a shortcut in the data that won't exist in real use. We had two: scheme presence (fixed by using `url_normalized`) and "https = malicious" (fixed by stripping the scheme). The test score dropped slightly after the fixes, but the model became honest.

**Q: How did you avoid overfitting?**
- dropout (0.3 and 0.2)
- a separate validation set
- early stopping with best-weight restore
- learning-rate halving
- a test set used only once, at the end

**Q: How did you split the data?**
A stratified 80/20 train/test split with seed 42, then 10% of train held out as validation. Every model was compared on the same test set.

**Q: Why binary cross-entropy and sigmoid?**
There is one yes/no output. Sigmoid gives a probability, and BCE is the matching loss: it punishes confident wrong answers heavily.

**Q: What is Adam?**
An optimiser that adapts the step size for each weight using running averages of the gradients. It works well with default settings.

**Q: How does it run offline?**
The app uses TFLite on the phone. The website exports the weights to JSON and runs the maths in plain JavaScript. No server is involved, so the URL never leaves the device.

**Q: Biggest weakness?**
It generalises poorly to real popular sites (amazon.in and wikipedia get flagged) because the dataset's safe URLs are narrow. The fix is more diverse safe data (Tranco top sites) plus an allowlist.

**Q: What would you do next?**
- add Tranco safe URLs and retrain
- tune the threshold for higher recall
- try a small transformer or a CNN+LSTM
- combine the model with a blocklist lookup
- check Python/Dart/JS parity before release
