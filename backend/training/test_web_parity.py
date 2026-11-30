#!/usr/bin/env python3
"""
File: test_web_parity.py

Checks that the website's JavaScript (docs/js/qrystal.js + docs/model.json)
gives the same answers as the trained Keras model:
  - JS encode() == Python encode() (train_char.py) for every test URL
  - |JS probability - Keras probability| <= 1e-4, and the same Safe/Not safe label
  - the JS allowlist gives the same decisions as mobile_app/test/known_sites_test.dart
    and uses exactly the lists in mobile_app/lib/known_sites.dart

Test URLs: a fixed random sample from the MUD dataset (url_normalized column),
20 real-world URLs, and tricky strings (unicode, emoji, very long, empty, ...).
Python writes them with its encodings and probabilities to a temp JSON file,
then test_web_parity.js (Node.js) compares the JavaScript results.

Run from the repo root (needs Node.js on PATH):
    python backend/training/test_web_parity.py [--n 600]
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
import pandas as pd
import tensorflow as tf

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from train_char import THRESHOLD, encode, preprocess  # noqa: E402

MODEL_PATH = "model_save/model_char.keras"
CSV_PATH = "data/MUD_malicious_urls_2026_V2.csv.gz"

REAL_URLS = [
    "https://www.google.com/", "https://github.com/Rohan12-stack/QRystal-app",
    "https://www.amazon.in/", "https://en.wikipedia.org/wiki/QR_code",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://pay.google.com/",
    "https://www.irctc.co.in/nget/train-search", "https://upi.npci.org.in/",
    "https://www.instagram.com/p/abc123/", "https://forms.gle/xyz",
    "https://www.hdfcbank.com/", "https://rohan12-stack.github.io/Achievements/",
    "http://192.168.4.20/login.php", "http://paypal-secure-login.verify-account.tk/update/",
    "https://bit.ly/3xYzAbc", "http://user@evil-site.ru//redirect/login",
    "https://secure-sbi-kyc-update.xyz/verify", "http://free-iphone-winner.ml/claim",
    "http://45.33.12.9:8080/bins/mozi.m", "https://amaz0n-giftcard.top/redeem?id=99",
]

TRICKY = [
    "", " ", "   ", "/", "///", "http://", "https://", "HTTPS://", "a",
    "https://emoji.example/\U0001F600\U0001F680/x", "\U0001F600" * 5,
    "https://b.com/" + "\U0001F600" * 210, "https://a.com/" + "x" * 250, "x" * 199, "x" * 200, "x" * 201,
    "  HTTP://Site.COM  ", "\t\nhttps://tabs.com\r\n", " https://nbsp.com　", "﻿https://bom.com",
    "\x1chttps://fs.com\x1f", "\u0085https://nel.com ", "https://аpple.com/login",
    "http://İstanbul.com", "http://Kelvin.com", "https://example.com/café",
    "https://xn--pple-43d.com", "http://http://double.com", "https://https://x.com",
    "http://user@evil.com/login", "http://google.com@evil.ru/x", "a@b@c", "@", "http://@",
    "http://192.168.0.1", "10.0.0.1/admin", "http://[::1]:8080/x", "http://0x7f000001/",
    "https://c.com/search?q=hello world&x=1", "HtTpS://MiXeD.CaSe/PaTh?Q=A#Frag",
    "https://example.com/\\back\\slash", "upi://pay?pa=x@upi&am=10", "mailto:someone@example.com",
    "WIFI:S:MyNet;T:WPA;P:secret;;", "tel:+911234567890", "just some text with spaces",
    "\ud83d", "x\udc00y", "\x00\x01\x7f", "~!@#$%^&*()_+{}|:\"<>?`-=[]\\;',./",
]


def build_cases(n, seed):
    df = pd.read_csv(CSV_PATH, usecols=["url_normalized"])
    sample = df["url_normalized"].dropna().astype(str).sample(n=n, random_state=seed).tolist()
    return [("mud", u) for u in sample] + [("real", u) for u in REAL_URLS] + [("tricky", u) for u in TRICKY]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=600, help="URLs sampled from the dataset")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()

    cases = build_cases(args.n, args.seed)
    ids = np.stack([encode(u) for _, u in cases])
    model = tf.keras.models.load_model(MODEL_PATH)
    probs = model.predict(ids, batch_size=256, verbose=0)[:, 0]

    data = {"threshold": THRESHOLD, "cases": [
        {"group": g, "url": u, "preprocessed": preprocess(u), "ids": i.tolist(), "prob": float(p)}
        for (g, u), i, p in zip(cases, ids, probs)]}

    fd, path = tempfile.mkstemp(suffix=".json", prefix="qrystal_parity_")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=True)
        r = subprocess.run(["node", os.path.join(HERE, "test_web_parity.js"), path])
    finally:
        os.remove(path)
    sys.exit(r.returncode)


if __name__ == "__main__":
    main()
