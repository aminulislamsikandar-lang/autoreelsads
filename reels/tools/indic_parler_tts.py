#!/usr/bin/env python3
"""EXPERIMENTAL open-source Assamese/Indic voice: AI4Bharat Indic Parler-TTS -> wav.

Use with:  TTS_PROVIDER=command,edge
           TTS_COMMAND='python tools/indic_parler_tts.py --text-file {text_file} --out {out}'

Setup:     pip install torch soundfile transformers git+https://github.com/huggingface/parler-tts.git
Notes:     ~3.5 GB model download, slow on CPU (many seconds per sentence), much faster on a GPU.
           NOT tested in the build sandbox (no model download there). Check the model card for the license
           and for the recommended speaker description before relying on it. If it fails, Orbit Reels falls
           back to the next provider (edge-tts) and then to a captions-only video.
"""
import argparse

ap = argparse.ArgumentParser()
ap.add_argument("--text-file", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--description", default="A female speaker delivers a clear, expressive speech at a moderate pace, with very clear audio and no background noise.")
a = ap.parse_args()

text = open(a.text_file, encoding="utf-8").read().strip()

import torch, soundfile as sf
from parler_tts import ParlerTTSForConditionalGeneration
from transformers import AutoTokenizer

device = "cuda" if torch.cuda.is_available() else "cpu"
name = "ai4bharat/indic-parler-tts"
model = ParlerTTSForConditionalGeneration.from_pretrained(name).to(device)
tok = AutoTokenizer.from_pretrained(name)
desc_tok = AutoTokenizer.from_pretrained(model.config.text_encoder._name_or_path)

desc_ids = desc_tok(a.description, return_tensors="pt").input_ids.to(device)
prompt_ids = tok(text, return_tensors="pt").input_ids.to(device)
with torch.no_grad():
    audio = model.generate(input_ids=desc_ids, prompt_input_ids=prompt_ids)
sf.write(a.out, audio.cpu().numpy().squeeze(), model.config.sampling_rate, format="WAV")
