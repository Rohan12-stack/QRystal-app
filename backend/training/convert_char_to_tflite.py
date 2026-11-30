#!/usr/bin/env python3
"""
File: convert_char_to_tflite.py

Convert the character-level Keras model (train_char.py) to TensorFlow Lite
for the Android app.

- Builtin TFLite ops only (no Flex / Select TF ops): tflite_flutter does not
  ship the Flex delegate.
- No quantisation: float32 weights keep the TFLite output identical to Keras
  (about 360 KB, small enough).
- Input: int32 [1, 200] character ids (see encode() in train_char.py).
  Output: float32 [1, 1] probability of "malicious".

Run from the repo root:
    python backend/training/convert_char_to_tflite.py \
        --model model_save/model_char.keras --out model_save/model_char.tflite
Then copy the output to mobile_app/assets/model.tflite.
"""

import argparse
import os

import tensorflow as tf


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', default='model_save/model_char.keras')
    ap.add_argument('--out', default='model_save/model_char.tflite')
    args = ap.parse_args()

    model = tf.keras.models.load_model(args.model)
    model.summary()

    converter = tf.lite.TFLiteConverter.from_keras_model(model)
    converter.target_spec.supported_ops = [tf.lite.OpsSet.TFLITE_BUILTINS]
    tflite_model = converter.convert()

    os.makedirs(os.path.dirname(args.out) or '.', exist_ok=True)
    with open(args.out, 'wb') as f:
        f.write(tflite_model)

    interp = tf.lite.Interpreter(model_content=tflite_model)
    inp = interp.get_input_details()[0]
    out = interp.get_output_details()[0]
    print(f"[INFO] input : {inp['dtype'].__name__} {list(inp['shape'])}")
    print(f"[INFO] output: {out['dtype'].__name__} {list(out['shape'])}")
    print(f"[INFO] Saved {args.out} ({len(tflite_model) / 1024:.1f} KB)")


if __name__ == '__main__':
    main()
