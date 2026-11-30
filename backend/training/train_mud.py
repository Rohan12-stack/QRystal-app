#!/usr/bin/env python3
"""
File: train_mud.py

Trains the QRystal URL classifier on the MUD malicious URLs 2026 V2 dataset
(632,844 URLs). Keeps the SAME 9 features and the SAME network shape as
train_model.py, so the new model drops into the app (TFLite) and the website
(TF.js) without any code changes there.

Labels: benign -> 0 (safe); phishing, defacement, malware -> 1 (malicious).

Uses the `url_normalized` column: in the raw `url` column most benign URLs have
no "http://" while every defacement URL does, so the model would just learn
"has a scheme = bad". Scanned QR codes always have a scheme, so normalized URLs
match real use.

This was an intermediate step; the final model is train_char.py. See about.md
at the repo root for the full accuracy journey.

Run from the repo root:
    python backend/training/train_mud.py --csv data/MUD_malicious_urls_2026_V2.csv.gz
"""

import argparse
import json
import os
import sys

import numpy as np
import pandas as pd
import tensorflow as tf
from sklearn.metrics import (accuracy_score, classification_report,
                             confusion_matrix, f1_score, precision_score,
                             recall_score)
from sklearn.model_selection import train_test_split

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# Feature Engineering & Selection: the 9 hand-made features live in
# train_model.featureExtraction (shared with the app's Dart code).
from train_model import featureExtraction  # noqa: E402  (same 9 features as the app)


# =============================================================================
# Model Selection: same 9-input MLP as train_model.py
# =============================================================================
def build_model():
    """Same architecture as train_model.py."""
    return tf.keras.models.Sequential([
        tf.keras.layers.Input(shape=(9,)),
        tf.keras.layers.BatchNormalization(),
        tf.keras.layers.Dense(32, activation='relu'),
        tf.keras.layers.Dropout(0.2),
        tf.keras.layers.BatchNormalization(),
        tf.keras.layers.Dense(16, activation='relu'),
        tf.keras.layers.Dropout(0.2),
        tf.keras.layers.BatchNormalization(),
        tf.keras.layers.Dense(8, activation='relu'),
        tf.keras.layers.Dense(1, activation='sigmoid'),
    ])


# =============================================================================
# Model Evaluation helper
# =============================================================================
def report(name, y_true, prob):
    pred = (prob >= 0.5).astype(int)
    m = {
        'accuracy': accuracy_score(y_true, pred),
        'precision': precision_score(y_true, pred),
        'recall': recall_score(y_true, pred),
        'f1': f1_score(y_true, pred),
    }
    print(f"\n=== {name} ===")
    for k, v in m.items():
        print(f"{k:>10}: {v * 100:.2f}%")
    print("confusion matrix [[TN FP] [FN TP]]:\n", confusion_matrix(y_true, pred))
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--csv', default='data/MUD_malicious_urls_2026_V2.csv.gz')
    ap.add_argument('--out', default='model_save/model_mud.keras')
    ap.add_argument('--old-model', default='model_save/model.keras')
    ap.add_argument('--epochs', type=int, default=50)
    ap.add_argument('--batch', type=int, default=256)
    ap.add_argument('--no-neutral-https', dest='neutral_https', action='store_false',
                    help='keep the https feature as-is (learns "https = malicious")')
    args = ap.parse_args()

    # Hyperparameter Tuning: knobs are the CLI args above (--epochs, --batch)
    # plus the Adam LR / ExponentialDecay and EarlyStopping patience below.
    tf.keras.utils.set_random_seed(42)

    # --- Data Preprocessing --------------------------------------------------
    df = pd.read_csv(args.csv, usecols=['url_normalized', 'class_label'], low_memory=False)
    df = df.dropna()
    y = (df['class_label'] != 'benign').astype(np.int32).values
    print(f"[INFO] {len(df):,} URLs | class counts:\n{df['class_label'].value_counts()}")

    # --- Feature Engineering: URL -> 9 numbers --------------------------------
    X = np.array([featureExtraction(u) for u in df['url_normalized']], dtype=np.float32)

    # --- Data Splitting -------------------------------------------------------
    # 80/20 test split (stratified), then 10% of train held out for early stopping.
    X_tr, X_te, y_tr, y_te, cls_tr, cls_te = train_test_split(
        X, y, df['class_label'].values, test_size=0.2, random_state=42, stratify=y)
    X_tr, X_val, y_tr, y_val = train_test_split(
        X_tr, y_tr, test_size=0.1, random_state=42, stratify=y_tr)

    # --- Model Evaluation: baseline ------------------------------------------
    # Baseline: the currently deployed model on the same unseen test set.
    old = None
    if os.path.exists(args.old_model):
        old_model = tf.keras.models.load_model(args.old_model)
        old = report('OLD model (deployed) on MUD test set', y_te,
                     old_model.predict(X_te, batch_size=4096, verbose=0).ravel())

    # --- Data Preprocessing: neutralise the https leak ------------------------
    # In this dataset only ~0.5% of benign URLs use https, so the model learns
    # "https = malicious" and flags google.com etc. Real QR codes are mostly
    # https, so randomise feature 7 (https_domain, index 6) during training to
    # make it carry no signal. The test set is left untouched for honest scoring.
    if args.neutral_https:
        rng = np.random.default_rng(42)
        X_tr[:, 6] = rng.integers(0, 2, len(X_tr))
        X_val[:, 6] = rng.integers(0, 2, len(X_val))

    # --- Model Training (LR schedule = exponential decay, 0.95 per epoch) ----
    model = build_model()
    steps_per_epoch = int(np.ceil(len(X_tr) / args.batch))
    lr = tf.keras.optimizers.schedules.ExponentialDecay(
        0.001, decay_steps=steps_per_epoch, decay_rate=0.95)
    model.compile(optimizer=tf.keras.optimizers.Adam(learning_rate=lr),
                  loss='binary_crossentropy', metrics=['accuracy'])
    model.fit(
        X_tr, y_tr, epochs=args.epochs, batch_size=args.batch,
        validation_data=(X_val, y_val), verbose=2,
        callbacks=[tf.keras.callbacks.EarlyStopping(
            monitor='val_loss', patience=5, restore_best_weights=True)])

    # --- Model Evaluation on the untouched test set ---------------------------
    prob = model.predict(X_te, batch_size=4096, verbose=0).ravel()
    new = report('NEW model on MUD test set', y_te, prob)
    print("\nPer-class detection (share of each class predicted malicious):")
    pred = (prob >= 0.5).astype(int)
    for c in sorted(set(cls_te)):
        mask = cls_te == c
        print(f"  {c:>10}: {pred[mask].mean() * 100:.2f}%  (n={mask.sum():,})")
    print(classification_report(y_te, pred, target_names=['safe', 'malicious'], digits=4))

    # --- Save model + metrics ------------------------------------------------
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    model.save(args.out)
    with open(os.path.splitext(args.out)[0] + '_metrics.json', 'w') as f:
        json.dump({'old_model': old, 'new_model': new, 'test_size': int(len(y_te))}, f, indent=2)
    print(f"[INFO] Model saved to {args.out}")


if __name__ == '__main__':
    main()
