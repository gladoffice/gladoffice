# SPDX-License-Identifier: Apache-2.0
"""Write packages/stt/tests/fixtures/mel.json: Whisper's log-mel of a fixed test tone and
samples of mel_filters.npz, the reference for mel.test.ts (numpy only, as whisper/audio.py
computes it with torch.stft: periodic Hann, reflect padding, last frame dropped).

Usage: python3 -I golden.py <dl-dir> <out.json>
"""
import json
import sys

import numpy as np


def log_mel(audio, filters):
    audio = np.pad(audio, (0, 480000 - len(audio)))
    padded = np.pad(audio, (200, 200), mode='reflect')
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(400) / 400)
    frames = np.stack([padded[i * 160:i * 160 + 400] * window for i in range(3001)])
    power = np.abs(np.fft.rfft(frames, axis=1)) ** 2
    mel = np.log10(np.maximum(filters @ power[:-1].T, 1e-10))
    mel = np.maximum(mel, mel.max() - 8)
    return (mel + 4) / 4


def main():
    dl, out = sys.argv[1], sys.argv[2]
    filters = np.load(f'{dl}/mel_filters.npz')
    t = np.arange(16000 * 2) / 16000
    # a rising tone and a quieter fixed one, two seconds
    audio = (0.5 * np.sin(2 * np.pi * (200 + 900 * t) * t) + 0.1 * np.sin(2 * np.pi * 3000 * t)).astype(np.float32)
    mel = log_mel(audio.astype(np.float64), filters['mel_80'].astype(np.float64))
    picks = [(m, f) for m in (0, 5, 20, 40, 79) for f in (0, 1, 50, 120, 199, 200, 2999)]
    rows = {
        'mel_80': [[m, k, float(filters['mel_80'][m, k])] for m in (0, 10, 40, 79) for k in range(0, 201, 5) if filters['mel_80'][m, k]],
        'mel_128': [[m, k, float(filters['mel_128'][m, k])] for m in (0, 64, 127) for k in range(0, 201, 5) if filters['mel_128'][m, k]],
    }
    with open(out, 'w') as f:
        json.dump({'mel': [[m, fr, float(mel[m, fr])] for m, fr in picks], 'filters': rows}, f)
        f.write('\n')


if __name__ == '__main__':
    main()
