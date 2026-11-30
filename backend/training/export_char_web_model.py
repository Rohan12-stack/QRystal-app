#!/usr/bin/env python3
"""
File: export_char_web_model.py

Exports the character-level CNN (model_save/model_char.keras, trained by
train_char.py) to docs/model.json, the weights file the QRystal website
(docs/) runs in the browser with plain JavaScript (docs/js/qrystal.js).

Format "qrystal-web-v2":
  maxLen, vocab, embedDim, threshold   preprocessing / model constants
  embedding  {rows, cols, w}           w = flat [vocab][embedDim]
  convs      [{kernelSize, filters, w, b}]   in Concatenate order;
             w = flat [kernelSize][embedDim][filters], padding 'same'
             (Keras pads (k-1)/2 zeros on each side for odd k), relu,
             then GlobalMaxPooling1D
  dense      [{units, activation, w, b}]     w = flat [in][out]
Weights are rounded to 6 significant digits to keep the file small; the
script checks that this changes the output by less than 1e-5.

Run from the repo root after retraining:
    python backend/training/export_char_web_model.py
"""

import json
import os
import sys

import numpy as np
import tensorflow as tf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train_char import MAX_LEN, THRESHOLD, VOCAB, encode  # noqa: E402

MODEL_PATH = "model_save/model_char.keras"
METRICS_PATH = "model_save/model_char_metrics.json"
OUTPUT_PATH = "docs/model.json"
SIG_DIGITS = 6

CHECK_URLS = [
    "https://www.google.com/", "http://192.168.4.20/login.php",
    "http://paypal-secure-login.verify-account.tk/update/", "https://bit.ly/3xYzAbc",
    "https://secure-sbi-kyc-update.xyz/verify", "http://45.33.12.9:8080/bins/mozi.m",
    "", "a", "https://example.com/" + "x" * 300,
]


def _round(a):
    return [float(f"{float(v):.{SIG_DIGITS}g}") for v in np.asarray(a, dtype=np.float64).ravel()]


def _producer(tensor):
    return tensor._keras_history.operation


def _layer_graph(model):
    """Return (embedding, [conv in concat order], [dense...]) after checking the
    architecture is exactly what qrystal.js implements."""
    L = tf.keras.layers
    by_type = lambda t: [l for l in model.layers if isinstance(l, t)]
    known = (L.InputLayer, L.Embedding, L.Conv1D, L.GlobalMaxPooling1D, L.Concatenate, L.Dropout, L.Dense)
    for l in model.layers:
        if not isinstance(l, known):
            raise ValueError(f"Unsupported layer for web export: {l.__class__.__name__}")
    (emb,), (concat,) = by_type(L.Embedding), by_type(L.Concatenate)
    if emb.get_config().get("mask_zero"):
        raise ValueError("mask_zero embeddings are not supported")

    convs = []
    for t in concat._inbound_nodes[0].input_tensors:  # Concatenate input order
        pool = _producer(t)
        conv = _producer(pool._inbound_nodes[0].input_tensors[0])
        assert isinstance(pool, L.GlobalMaxPooling1D) and isinstance(conv, L.Conv1D)
        assert _producer(conv._inbound_nodes[0].input_tensors[0]) is emb
        c = conv.get_config()
        assert c["padding"] == "same" and tuple(c["strides"]) == (1,) and tuple(c["dilation_rate"]) == (1,)
        assert c["activation"] == "relu" and c["use_bias"] and c["kernel_size"][0] % 2 == 1
        convs.append(conv)

    dense = by_type(L.Dense)
    assert [d.get_config()["activation"] for d in dense] == ["relu", "sigmoid"]
    assert _producer(dense[0]._inbound_nodes[0].input_tensors[0]).__class__ in (L.Dropout, L.Concatenate)
    return emb, convs, dense


def reference_predict(m, ids):
    """NumPy re-implementation of the forward pass, from the exported dict."""
    E = np.array(m["embedding"]["w"]).reshape(m["vocab"], m["embedDim"])
    x = E[ids]  # (maxLen, embedDim)
    pooled = []
    for c in m["convs"]:
        k, f = c["kernelSize"], c["filters"]
        W = np.array(c["w"]).reshape(k, m["embedDim"], f)
        pad = (k - 1) // 2
        xp = np.vstack([np.zeros((pad, m["embedDim"])), x, np.zeros((pad, m["embedDim"]))])
        out = sum(xp[j:j + len(ids)] @ W[j] for j in range(k)) + np.array(c["b"])
        pooled.append(np.maximum(out, 0).max(axis=0))
    h = np.concatenate(pooled)
    for d in m["dense"]:
        h = h @ np.array(d["w"]).reshape(-1, d["units"]) + np.array(d["b"])
        h = np.maximum(h, 0) if d["activation"] == "relu" else 1 / (1 + np.exp(-h))
    return float(h[0])


def export(model_path=MODEL_PATH, output_path=OUTPUT_PATH):
    model = tf.keras.models.load_model(model_path)
    emb, convs, dense = _layer_graph(model)
    (E,) = emb.get_weights()
    assert E.shape == (VOCAB, E.shape[1])

    out = {
        "format": "qrystal-web-v2",
        "model": "char-cnn",
        "source": model_path.replace("\\", "/"),
        "maxLen": MAX_LEN,
        "vocab": VOCAB,
        "embedDim": int(E.shape[1]),
        "threshold": THRESHOLD,
    }
    if os.path.exists(METRICS_PATH):
        with open(METRICS_PATH) as f:
            out["metrics"] = {k: round(v, 4) for k, v in json.load(f)["char_model"].items()}
    out["embedding"] = {"rows": int(E.shape[0]), "cols": int(E.shape[1]), "w": _round(E)}
    out["convs"] = []
    for conv in convs:
        W, b = conv.get_weights()
        out["convs"].append({"kernelSize": int(W.shape[0]), "filters": int(W.shape[2]),
                             "w": _round(W), "b": _round(b)})
    out["dense"] = []
    for d in dense:
        W, b = d.get_weights()
        out["dense"].append({"units": int(W.shape[1]), "activation": d.get_config()["activation"],
                             "w": _round(W), "b": _round(b)})

    # Check: rounded weights must give (almost) the same answers as Keras.
    ids = np.stack([encode(u) for u in CHECK_URLS])
    keras_p = model.predict(ids, verbose=0)[:, 0]
    ref_p = np.array([reference_predict(out, i) for i in ids])
    diff = float(np.abs(keras_p - ref_p).max())
    print(f"[CHECK] max |keras - rounded numpy| over {len(ids)} URLs = {diff:.2e}")
    if diff > 1e-5:
        raise SystemExit("[ERROR] rounding changed the predictions too much")

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    size = os.path.getsize(output_path)
    print(f"[SUCCESS] Web model written to {output_path} ({size / 1024:.0f} KB, "
          f"convs k={[c['kernelSize'] for c in out['convs']]})")


if __name__ == "__main__":
    export()
