# SPDX-License-Identifier: Apache-2.0
"""Dev-time checks on native onnxruntime (CPU).

Usage:
  <venv>/bin/python -I analyze_native.py <build-dir> quality   # variants vs fp32, durations output, hop
  <venv>/bin/python -I analyze_native.py <build-dir> voices [name ...]  # objective proxies per voice

The graph's two random nodes (RandomUniformLike / RandomNormalLike in the harmonic source)
get a fixed seed in an in-memory copy, so variants can be compared sample by sample. The
shipped files keep them unseeded.
"""
import glob
import json
import os
import sys
import time

import numpy as np
import onnx
import onnxruntime as ort

HOP = 600  # samples per duration frame at 24 kHz
SR = 24000


def seeded(path, seed):
    m = onnx.load(path)
    for n in m.graph.node:
        if n.op_type in ("RandomUniformLike", "RandomNormalLike"):
            for a in list(n.attribute):
                if a.name == "seed":
                    n.attribute.remove(a)
            n.attribute.append(onnx.helper.make_attribute("seed", float(seed)))
    return m.SerializeToString()


def session(model_bytes, threads=4):
    so = ort.SessionOptions()
    so.intra_op_num_threads = threads
    return ort.InferenceSession(model_bytes, so, providers=["CPUExecutionProvider"])


def voice(root, name):
    return np.fromfile(os.path.join(root, "dl", "voices", name + ".bin"), dtype=np.float32).reshape(-1, 256)


def synth(sess, ids, style, speed=1.0):
    w, d = sess.run(None, {
        "input_ids": np.array([ids], np.int64),
        "style": style[None].astype(np.float32),
        "speed": np.array([speed], np.float32),
    })
    return w, d


_MEL = {}


def logmel(x, n_fft=1024, hop=256, n_mels=80):
    if n_fft not in _MEL:
        f = np.linspace(0, SR / 2, n_fft // 2 + 1)
        mel = lambda h: 2595 * np.log10(1 + h / 700)
        imel = lambda m: 700 * (10 ** (m / 2595) - 1)
        pts = imel(np.linspace(mel(0), mel(SR / 2), n_mels + 2))
        fb = np.zeros((n_mels, f.size))
        for i in range(n_mels):
            lo, c, hi = pts[i], pts[i + 1], pts[i + 2]
            fb[i] = np.clip(np.minimum((f - lo) / (c - lo), (hi - f) / (hi - c)), 0, None)
        _MEL[n_fft] = fb
    win = np.hanning(n_fft)
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, n_fft // 2), n_fft)[::hop] * win
    spec = np.abs(np.fft.rfft(frames, axis=1)) ** 2
    return np.log10(np.maximum(_MEL[n_fft] @ spec.T, 1e-10)).T


def mel_dist(a, b):
    """Mean absolute log10-mel difference in dB (10 * |diff|), frames truncated to the shorter."""
    ma, mb = logmel(a), logmel(b)
    k = min(len(ma), len(mb))
    return float(np.mean(np.abs(ma[:k] - mb[:k])) * 10)


def dtw_mel_dist(a, b):
    """Log-mel distance in dB after dynamic time warping, so a one-frame duration change does
    not shift (and penalise) everything after it."""
    ma, mb = logmel(a), logmel(b)
    cost = np.abs(ma[:, None, :] - mb[None, :, :]).mean(axis=2) * 10
    n, m = cost.shape
    acc = np.full((n + 1, m + 1), np.inf)
    acc[0, 0] = 0
    steps = np.zeros((n + 1, m + 1), np.int32)
    for i in range(1, n + 1):
        for j in range(max(1, i - 200), min(m, i + 200) + 1):
            prev = (acc[i - 1, j - 1], acc[i - 1, j], acc[i, j - 1])
            k = int(np.argmin(prev))
            acc[i, j] = cost[i - 1, j - 1] + prev[k]
            steps[i, j] = steps[(i - 1, i - 1, i)[k], (j - 1, j, j - 1)[k]] + 1
    return float(acc[n, m] / steps[n, m])


def quality(root):
    jobs = [j for j in json.load(open(os.path.join(root, "jobs", "sentences.json"), encoding="utf-8")) if j["n"] > 0]
    pairs = [(j, v) for j in jobs for v in (["zf_001", "zm_010"] if j["lang"] == "zh" else ["af_maple"])]
    variants = [v for v in ["fp32", "q8", "q8w", "q4", "q4b64", "q4-mmnb", "q8-own"] if os.path.exists(os.path.join(root, "model", v + ".onnx"))]
    res = {}
    ref = {}
    for var in ["fp32@seed2"] + variants:
        name, seed = (var.split("@")[0], 2) if "@" in var else (var, 1)
        t = time.time()
        s = session(seeded(os.path.join(root, "model", name + ".onnx"), seed))
        create = time.time() - t
        rows = []
        for j, v in pairs:
            st = voice(root, v)[len(j["ids"]) - 2]
            t = time.time()
            w, d = synth(s, j["ids"], st)
            ms = (time.time() - t) * 1000
            key = f"{j['lang']}-{j['n']}-{v}"
            row = dict(key=key, samples=int(w.size), dur_sum=int(d.sum()), hop_ok=int(d.sum()) * HOP == w.size, ms=ms)
            if var == "fp32":
                ref[key] = (w, d)
                # durations are after speed scaling: speed 2 halves them (rounded, min 1)
                _, d2 = synth(s, j["ids"], st, 2.0)
                row["speed2_ratio"] = float(d2.sum() / d.sum())
            rows.append((key, w, d, row))
        res[var] = dict(create_s=create, rows=[])
        for key, w, d, row in rows:
            if key in ref:
                rw, rd = ref[key]
                row["dur_equal"] = bool(np.array_equal(rd, d))
                row["dur_absdiff_frames"] = int(np.abs(rd.astype(int) - d.astype(int)).sum()) if rd.shape == d.shape else None
                if rw.size == w.size:
                    row["corr"] = float(np.corrcoef(rw, w)[0, 1])
                    row["max_abs_diff"] = float(np.abs(rw - w).max())
                row["mel_db"] = mel_dist(rw, w)
                row["dtw_mel_db"] = dtw_mel_dist(rw, w)
            res[var]["rows"].append(row)
        print(var, round(create, 2), json.dumps({k: res[var]["rows"][0].get(k) for k in ("corr", "mel_db", "dur_equal", "hop_ok")}), flush=True)
    # fp32@seed2 was run before fp32 existed in ref; compare now
    s2 = session(seeded(os.path.join(root, "model", "fp32.onnx"), 2))
    res["fp32@seed2"]["rows"] = []
    for j, v in pairs:
        key = f"{j['lang']}-{j['n']}-{v}"
        w, d = synth(s2, j["ids"], voice(root, v)[len(j["ids"]) - 2])
        rw, rd = ref[key]
        res["fp32@seed2"]["rows"].append(dict(key=key, dur_equal=bool(np.array_equal(rd, d)),
                                               corr=float(np.corrcoef(rw, w)[0, 1]) if rw.size == w.size else None,
                                               mel_db=mel_dist(rw, w), dtw_mel_db=dtw_mel_dist(rw, w)))
    summary = {}
    for var, r in res.items():
        rows = r["rows"]
        summary[var] = dict(
            create_s=round(r.get("create_s", 0), 2),
            dur_equal=f"{sum(x.get('dur_equal', False) for x in rows)}/{len(rows)}",
            dur_absdiff_frames=sum((x.get("dur_absdiff_frames") or 0) for x in rows),
            corr_mean=round(float(np.mean([x["corr"] for x in rows if x.get("corr") is not None])), 6) if any(x.get("corr") is not None for x in rows) else None,
            mel_db_mean=round(float(np.mean([x["mel_db"] for x in rows if "mel_db" in x])), 4),
            dtw_mel_db_mean=round(float(np.mean([x["dtw_mel_db"] for x in rows if "dtw_mel_db" in x])), 4),
            hop_ok=all(x.get("hop_ok", True) for x in rows),
        )
    out = dict(summary=summary, detail=res)
    json.dump(out, open(os.path.join(root, "native-quality.json"), "w"), indent=1)
    print(json.dumps(summary, indent=1))


def voices(root, only=None):
    jobs = {j["n"]: j for j in json.load(open(os.path.join(root, "jobs", "sentences.json"), encoding="utf-8")) if j["lang"] == "zh"}
    s = session(seeded(os.path.join(root, "model", "fp32.onnx"), 1), threads=2)
    rows = []
    for path in sorted(glob.glob(os.path.join(root, "dl", "voices", "*.bin"))):
        name = os.path.basename(path)[:-4]
        if only and name not in only:
            continue
        vv = voice(root, name)
        for n in (0, 1):
            j = jobs[n]
            w, d = synth(s, j["ids"], vv[len(j["ids"]) - 2])
            a = np.abs(w)
            peak = float(a.max())
            # crude pitch: autocorrelation over voiced 40 ms frames, 70-400 Hz
            f0s = []
            fl = 960
            for i in range(0, w.size - fl, fl):
                fr = w[i:i + fl] - w[i:i + fl].mean()
                if np.sqrt((fr ** 2).mean()) < 0.1 * np.sqrt((w ** 2).mean()) * 2:
                    continue
                ac = np.correlate(fr, fr, "full")[fl - 1:]
                lo, hi = SR // 400, SR // 70
                k = lo + int(np.argmax(ac[lo:hi]))
                if ac[k] > 0.4 * ac[0]:
                    f0s.append(SR / k)
            inner = d[1:-1]
            rows.append(dict(voice=name, n=n, sec=round(w.size / SR, 2), peak=round(peak, 3),
                             clip=int((a >= 0.999).sum()), rms_db=round(float(20 * np.log10(np.sqrt((w ** 2).mean()) + 1e-9)), 1),
                             f0_median=round(float(np.median(f0s)), 0) if f0s else None,
                             max_tok_frames=int(inner.max()), lead=int(d[0]), tail=int(d[-1]),
                             nonfinite=int((~np.isfinite(w)).sum())))
        print(rows[-2], rows[-1], flush=True)
    json.dump(rows, open(os.path.join(root, "voice-proxies%s.json" % ("-" + "-".join(only) if only else "")), "w"), indent=1)


if __name__ == "__main__":
    if sys.argv[2] == "voices":
        voices(os.path.abspath(sys.argv[1]), sys.argv[3:] or None)
    else:
        quality(os.path.abspath(sys.argv[1]))
