"""
File: export_web_model.py

LEGACY: exports the old 9-feature model (model_save/model.keras) in format
"qrystal-web-v1". The website now uses the character-level CNN, exported by
export_char_web_model.py (format "qrystal-web-v2"); docs/js/qrystal.js no
longer reads v1. Running this script OVERWRITES docs/model.json with the old
model, so only use it to reproduce the old website.

Original description: exports the trained Keras model to docs/model.json, the
small weights file the website uses to run the model in the browser:

    python backend/training/export_web_model.py
"""

#!/usr/bin/env python3

import json
import os
import tensorflow as tf

MODEL_PATH = "model_save/model.keras"
OUTPUT_PATH = "docs/model.json"


def export(model_path=MODEL_PATH, output_path=OUTPUT_PATH):
    model = tf.keras.models.load_model(model_path)
    layers = []
    for layer in model.layers:
        if isinstance(layer, tf.keras.layers.BatchNormalization):
            gamma, beta, mean, var = [w.tolist() for w in layer.get_weights()]
            layers.append({"type": "batchnorm", "gamma": gamma, "beta": beta,
                           "moving_mean": mean, "moving_variance": var,
                           "epsilon": float(layer.epsilon)})
        elif isinstance(layer, tf.keras.layers.Dense):
            kernel, bias = [w.tolist() for w in layer.get_weights()]
            layers.append({"type": "dense", "kernel": kernel, "bias": bias,
                           "activation": layer.get_config()["activation"]})
        elif isinstance(layer, tf.keras.layers.Dropout):
            continue  # Dropout does nothing at prediction time
        else:
            raise ValueError(f"Unsupported layer for web export: {layer.__class__.__name__}")

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w") as f:
        json.dump({"format": "qrystal-web-v1", "inputs": 9, "layers": layers}, f)
    print(f"[SUCCESS] Web model written to {output_path} ({len(layers)} layers)")


if __name__ == "__main__":
    export()
