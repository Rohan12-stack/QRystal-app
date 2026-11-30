#!/usr/bin/env python3
"""
File: train_char.py

Character-level URL classifier for QRystal, trained on the MUD malicious URLs
2026 V2 dataset. Instead of hand-made features, the model reads the URL one
character at a time and learns the warning patterns itself.

Labels: benign -> 0 (safe); phishing, defacement, malware -> 1 (malicious).

Pre-processing (must be identical in Python, Dart and JavaScript):
  1. lowercase the URL and trim spaces
  2. remove a leading "http://" or "https://"
     (in this dataset almost no safe URL uses https, so leaving the scheme in
      teaches the model "https = malicious", which is wrong for real QR codes)
  3. remove trailing "/" characters
  4. map each character: printable ASCII 32..126 -> 1..95, anything else -> 96,
     padding -> 0
  5. cut to MAX_LEN characters, pad with 0 at the end

Full write-up (dataset, results, accuracy journey, limitations): about.md
at the repo root.

Run from the repo root:
    python backend/training/train_char.py --csv data/MUD_malicious_urls_2026_V2.csv.gz
"""

import argparse
import json
import os

import numpy as np
import pandas as pd
import tensorflow as tf
from sklearn.metrics import (accuracy_score, confusion_matrix, f1_score,
                             precision_score, recall_score)
from sklearn.model_selection import train_test_split

# =============================================================================
# Hyperparameter Tuning: all the knobs live here
# =============================================================================
# Values were picked by hand (no grid search). Two things tune themselves
# while training (see main()):
#   - ReduceLROnPlateau halves the learning rate when val_loss stops improving
#   - EarlyStopping stops training and restores the best weights if val_loss
#     does not improve for EARLY_STOP_PATIENCE epochs
MAX_LEN = 200            # characters kept per URL (longer ones are cut)
VOCAB = 97               # 0 = pad, 1..95 = ASCII 32..126, 96 = other
EMBED_DIM = 32           # size of each character's learned vector
CONV_FILTERS = 128       # filters per convolution branch
KERNEL_SIZES = (3, 5, 7)  # window widths: 3-, 5- and 7-character patterns
DENSE_UNITS = 64
DROPOUT_AFTER_CONCAT = 0.3
DROPOUT_AFTER_DENSE = 0.2
LEARNING_RATE = 1e-3     # Adam starting learning rate
EPOCHS = 15              # maximum epochs (--epochs)
BATCH_SIZE = 512         # (--batch)
EARLY_STOP_PATIENCE = 3
LR_FACTOR = 0.5          # ReduceLROnPlateau: new_lr = lr * LR_FACTOR
LR_PATIENCE = 1
THRESHOLD = 0.5          # probability >= THRESHOLD -> malicious
SEED = 42                # random seed for TF, numpy and the data splits
TEST_SIZE = 0.2          # 80/20 train/test
VAL_SIZE = 0.1           # 10% of train held out for early stopping


# =============================================================================
# Data Preprocessing: clean each URL the same way the app and website will
# =============================================================================
def preprocess(url):
    u = str(url).strip().lower()
    for p in ('https://', 'http://'):
        if u.startswith(p):
            u = u[len(p):]
            break
    return u.rstrip('/')


# =============================================================================
# Feature Engineering & Selection
# =============================================================================
# No hand-made features here. Each character becomes an integer id, and the
# Embedding + Conv1D layers learn which character patterns matter. This
# replaced the earlier 9- and 53-feature versions, and it is easy to copy
# exactly into Dart and JavaScript.
def encode(url):
    ids = np.zeros(MAX_LEN, dtype=np.int32)
    for i, ch in enumerate(preprocess(url)[:MAX_LEN]):
        c = ord(ch)
        ids[i] = c - 31 if 32 <= c <= 126 else 96
    return ids


# =============================================================================
# Model Selection: character-level CNN
# =============================================================================
# Embedding -> three parallel Conv1D branches (kernel 3/5/7) -> global max pool
# -> concatenate -> dropout -> dense -> sigmoid. Chosen over the 9-feature MLP,
# 53-feature MLP and gradient boosting (see about.md for the comparison).
def build_model():
    inp = tf.keras.layers.Input(shape=(MAX_LEN,), dtype='int32', name='chars')
    x = tf.keras.layers.Embedding(VOCAB, EMBED_DIM)(inp)
    branches = []
    for k in KERNEL_SIZES:
        b = tf.keras.layers.Conv1D(CONV_FILTERS, k, padding='same', activation='relu')(x)
        branches.append(tf.keras.layers.GlobalMaxPooling1D()(b))
    x = tf.keras.layers.Concatenate()(branches)
    x = tf.keras.layers.Dropout(DROPOUT_AFTER_CONCAT)(x)
    x = tf.keras.layers.Dense(DENSE_UNITS, activation='relu')(x)
    x = tf.keras.layers.Dropout(DROPOUT_AFTER_DENSE)(x)
    out = tf.keras.layers.Dense(1, activation='sigmoid')(x)
    return tf.keras.Model(inp, out)


# =============================================================================
# Model Evaluation helper
# =============================================================================
def metrics(y, prob):
    pred = (prob >= THRESHOLD).astype(int)
    return {
        'accuracy': accuracy_score(y, pred), 'precision': precision_score(y, pred),
        'recall': recall_score(y, pred), 'f1': f1_score(y, pred),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--csv', default='data/MUD_malicious_urls_2026_V2.csv.gz')
    ap.add_argument('--out', default='model_save/model_char.keras')
    ap.add_argument('--epochs', type=int, default=EPOCHS)
    ap.add_argument('--batch', type=int, default=BATCH_SIZE)
    args = ap.parse_args()

    tf.keras.utils.set_random_seed(SEED)

    # --- Data Preprocessing: load, label, encode -----------------------------
    # url_normalized (not raw url): every URL has a scheme, like a scanned QR.
    df = pd.read_csv(args.csv, usecols=['url_normalized', 'class_label'], low_memory=False).dropna()
    y = (df['class_label'] != 'benign').astype(np.int32).values
    X = np.stack([encode(u) for u in df['url_normalized']])
    print(f"[INFO] {len(df):,} URLs encoded to {X.shape}")

    # --- Data Splitting ------------------------------------------------------
    # Same 80/20 stratified test split (random_state=42) as train_mud.py, then
    # 10% of train held out as validation for early stopping / LR schedule.
    X_tr, X_te, y_tr, y_te, _, cls_te = train_test_split(
        X, y, df['class_label'].values, test_size=TEST_SIZE, random_state=SEED, stratify=y)
    X_tr, X_val, y_tr, y_val = train_test_split(
        X_tr, y_tr, test_size=VAL_SIZE, random_state=SEED, stratify=y_tr)

    # --- Model Training ------------------------------------------------------
    # Adam + binary cross-entropy. Callbacks = the automatic tuning part:
    # EarlyStopping (restore best weights) and ReduceLROnPlateau (halve LR).
    model = build_model()
    model.compile(optimizer=tf.keras.optimizers.Adam(LEARNING_RATE),
                  loss='binary_crossentropy', metrics=['accuracy'])
    model.fit(X_tr, y_tr, epochs=args.epochs, batch_size=args.batch,
              validation_data=(X_val, y_val), verbose=2,
              callbacks=[
                  tf.keras.callbacks.EarlyStopping(monitor='val_loss',
                                                   patience=EARLY_STOP_PATIENCE,
                                                   restore_best_weights=True),
                  tf.keras.callbacks.ReduceLROnPlateau(monitor='val_loss', factor=LR_FACTOR,
                                                       patience=LR_PATIENCE),
              ])

    # --- Model Evaluation (on the untouched test set) ------------------------
    prob = model.predict(X_te, batch_size=4096, verbose=0).ravel()
    m = metrics(y_te, prob)
    print("\n=== CHAR model on MUD test set ===")
    for k, v in m.items():
        print(f"{k:>10}: {v * 100:.2f}%")
    pred = (prob >= THRESHOLD).astype(int)
    print("confusion matrix [[TN FP] [FN TP]]:\n", confusion_matrix(y_te, pred))
    per_class = {}
    for c in sorted(set(cls_te)):
        per_class[c] = float(pred[cls_te == c].mean())
        print(f"  {c:>10}: {per_class[c] * 100:.2f}% flagged malicious")

    # --- Save model + metrics ------------------------------------------------
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    model.save(args.out)
    with open(os.path.splitext(args.out)[0] + '_metrics.json', 'w') as f:
        json.dump({'char_model': m, 'flagged_per_class': per_class,
                   'test_size': int(len(y_te)), 'max_len': MAX_LEN}, f, indent=2)
    print(f"[INFO] Model saved to {args.out}")


if __name__ == '__main__':
    main()
