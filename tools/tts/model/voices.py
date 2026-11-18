# SPDX-License-Identifier: Apache-2.0
"""Screen voices by objective proxies on native onnxruntime (dev time; the owner listens last).

Usage: <venv>/bin/python -I voices.py <build-dir> [--model q4] [--threads 3]
Runs zh sentences 1-5 for every zf_/zm_ voice and en sentences 1-3 for the English voices
(v1.1-zh's af_/bf_ plus the Kokoro v1.0 male candidates in <build-dir>/dl-v10/voices), appends one
JSON line per (voice, sentence) to <build-dir>/voices/screen.jsonl (resumable) and writes
<build-dir>/voices/summary.json.

Proxies per run:
  sec, total_ratio     audio length, and its ratio to the median of all voices for that sentence
  max_tok_frames       longest single token (pads excluded), 25 ms frames
  clip, nonfinite      samples at |x| >= 0.999, non-finite samples
  lead_noise_db,       RMS of the leading / trailing pad region relative to the speech RMS
  tail_noise_db
  f0_median, f0_iqr_st pitch (normalised autocorrelation, 10 ms hop) median in Hz and spread in semitones
  tone_ok, tone_n      zh only: syllables whose pitch shape matches the tone digit in the phonemes
                       (1: flat and not low, 2: rising, 3: low, 4: falling; neutral tone skipped)
"""
import glob
import json
import os
import sys

import numpy as np
import onnxruntime as ort

SR = 24000
HOP = 600


def f0_track(w, hop=240, win=960, fmin=70, fmax=450):
    n = 1 + max(0, (w.size - win) // hop)
    frames = np.lib.stride_tricks.sliding_window_view(w, win)[::hop][:n].astype(np.float64)
    frames = frames - frames.mean(axis=1, keepdims=True)
    energy = (frames ** 2).sum(axis=1)
    spec = np.fft.rfft(frames, 2 * win, axis=1)
    ac = np.fft.irfft(np.abs(spec) ** 2, axis=1)[:, :win]
    lo, hi = SR // fmax, SR // fmin
    k = lo + np.argmax(ac[:, lo:hi], axis=1)
    peak = ac[np.arange(n), k] / np.maximum(ac[:, 0], 1e-12)
    rms = np.sqrt(energy / win)
    voiced = (peak > 0.55) & (rms > 0.1 * np.sqrt((w.astype(np.float64) ** 2).mean()))
    f0 = np.where(voiced, SR / k, np.nan)
    return f0  # frame i centred at i*hop + win/2


def syllables(ph):
    """(first char index, last char index incl. tone digit, tone) for each zh syllable."""
    out, start = [], None
    for i, c in enumerate(ph):
        if c.isdigit():
            if start is not None:
                out.append((start, i, int(c)))
            start = None
        elif c in "/ ,.?!，。？！;:":
            start = None
        elif start is None:
            start = i
    return out


def tone_check(ph, dur, f0, med):
    # token index = char index + 1 (pad at 0)
    cum = np.concatenate([[0], np.cumsum(dur)])
    ok = n = 0
    for a, b, tone in syllables(ph):
        if tone == 5:
            continue
        s0, s1 = cum[a + 1] * HOP, cum[b + 2] * HOP
        i0, i1 = int((s0 - 480) // 240), int((s1 - 480) // 240)
        seg = f0[max(i0, 0):max(i1, 0)]
        t = np.nonzero(~np.isnan(seg))[0]
        if t.size < 5:
            continue
        st = 12 * np.log2(seg[t] / med)
        slope, icpt = np.polyfit(t, st, 1)
        delta = slope * (t[-1] - t[0])
        mean = st.mean()
        n += 1
        ok += bool({1: abs(delta) < 2.5 and mean > -1.5, 2: delta > 1.0, 3: mean < 0 or st.min() < -2, 4: delta < -1.5}[tone])
    return int(ok), int(n)


def main():
    root = os.path.abspath(sys.argv[1])
    args = sys.argv[2:]
    model = args[args.index("--model") + 1] if "--model" in args else "q4"
    threads = int(args[args.index("--threads") + 1]) if "--threads" in args else 3
    out_dir = os.path.join(root, "voices")
    os.makedirs(out_dir, exist_ok=True)
    log = os.path.join(out_dir, "screen.jsonl")
    done = set()
    if os.path.exists(log):
        for line in open(log):
            r = json.loads(line)
            done.add((r["voice"], r["lang"], r["n"]))
    sents = json.load(open(os.path.join(root, "jobs", "sentences.json"), encoding="utf-8"))
    vfiles = sorted(glob.glob(os.path.join(root, "dl", "voices", "*.bin")) + glob.glob(os.path.join(root, "dl-v10", "voices", "*.bin")))
    so = ort.SessionOptions()
    so.intra_op_num_threads = threads
    sess = ort.InferenceSession(os.path.join(root, "model", model + ".onnx"), so, providers=["CPUExecutionProvider"])
    with open(log, "a") as fh:
        for path in vfiles:
            name = os.path.basename(path)[:-4]
            lang = "zh" if name[0] == "z" else "en"
            pack = np.fromfile(path, dtype=np.float32).reshape(-1, 256)
            for s in sents:
                if s["lang"] != lang:
                    continue
                if (name, lang, s["n"]) in done:
                    continue
                ids = s["ids"]
                w, d = sess.run(None, {"input_ids": np.array([ids], np.int64), "style": pack[len(ids) - 2][None],
                                       "speed": np.array([1], np.float32)})
                a = np.abs(w)
                lead, tail = int(d[0]) * HOP, int(d[-1]) * HOP
                speech = w[lead:w.size - tail]
                srms = np.sqrt((speech.astype(np.float64) ** 2).mean()) + 1e-12
                db = lambda x: float(20 * np.log10(np.sqrt((x.astype(np.float64) ** 2).mean()) / srms + 1e-12)) if x.size else None
                f0 = f0_track(w)
                fv = f0[~np.isnan(f0)]
                med = float(np.median(fv)) if fv.size else float("nan")
                row = dict(voice=name, lang=lang, n=s["n"], sec=round(w.size / SR, 3), frames=int(d.sum()),
                           durations=[int(x) for x in d], max_tok_frames=int(d[1:-1].max()),
                           clip=int((a >= 0.999).sum()), nonfinite=int((~np.isfinite(w)).sum()), peak=round(float(a.max()), 3),
                           lead_noise_db=db(w[:lead]), tail_noise_db=db(w[w.size - tail:]),
                           f0_median=round(med, 1) if fv.size else None,
                           f0_iqr_st=round(float(12 * np.log2(np.percentile(fv, 75) / np.percentile(fv, 25))), 2) if fv.size > 4 else None,
                           voiced_frac=round(float(fv.size / f0.size), 3))
                if lang == "zh" and fv.size:
                    row["tone_ok"], row["tone_n"] = tone_check(s["ph"], d, f0, med)
                fh.write(json.dumps(row) + "\n")
                fh.flush()
            print(name, flush=True)
    summarize(root)


def summarize(root):
    rows = [json.loads(l) for l in open(os.path.join(root, "voices", "screen.jsonl"))]
    med = {}
    for r in rows:
        med.setdefault((r["lang"], r["n"]), []).append(r["frames"])
    med = {k: float(np.median(v)) for k, v in med.items()}
    ref = {r["n"]: r for r in rows if r["voice"] == "af_maple"}
    out = {}
    for r in rows:
        v = out.setdefault(r["voice"], dict(runs=0, clip=0, nonfinite=0, max_tok_frames=0, ratios=[], f0=[], iqr=[], lead=[], tail=[], tone_ok=0, tone_n=0, dur_corr_maple=[]))
        v["runs"] += 1
        v["clip"] += r["clip"]
        v["nonfinite"] += r["nonfinite"]
        v["max_tok_frames"] = max(v["max_tok_frames"], r["max_tok_frames"])
        v["ratios"].append(r["frames"] / med[(r["lang"], r["n"])])
        if r["f0_median"]:
            v["f0"].append(r["f0_median"])
        if r["f0_iqr_st"] is not None:
            v["iqr"].append(r["f0_iqr_st"])
        v["lead"].append(r["lead_noise_db"])
        v["tail"].append(r["tail_noise_db"])
        v["tone_ok"] += r.get("tone_ok", 0)
        v["tone_n"] += r.get("tone_n", 0)
        if r["lang"] == "en" and r["n"] in ref:
            a, b = np.array(ref[r["n"]]["durations"][1:-1]), np.array(r["durations"][1:-1])
            v["dur_corr_maple"].append(float(np.corrcoef(a, b)[0, 1]))
            v.setdefault("ratio_maple", []).append(r["frames"] / ref[r["n"]]["frames"])
    summary = {}
    for name, v in out.items():
        summary[name] = dict(
            runs=v["runs"], clip=v["clip"], nonfinite=v["nonfinite"], max_tok_frames=v["max_tok_frames"],
            ratio_min=round(min(v["ratios"]), 3), ratio_max=round(max(v["ratios"]), 3), ratio_mean=round(float(np.mean(v["ratios"])), 3),
            f0_median=round(float(np.median(v["f0"])), 1) if v["f0"] else None,
            f0_iqr_st=round(float(np.median(v["iqr"])), 2) if v["iqr"] else None,
            lead_noise_db=round(max(x for x in v["lead"] if x is not None), 1),
            tail_noise_db=round(max(x for x in v["tail"] if x is not None), 1),
            tone=round(v["tone_ok"] / v["tone_n"], 3) if v["tone_n"] else None,
            dur_corr_maple=round(float(np.mean(v["dur_corr_maple"])), 3) if v["dur_corr_maple"] else None,
            ratio_maple=[round(x, 3) for x in v.get("ratio_maple", [])] or None,
        )
    json.dump(summary, open(os.path.join(root, "voices", "summary.json"), "w"), indent=1)
    return summary


if __name__ == "__main__":
    if "--summary" in sys.argv:
        print(json.dumps(summarize(os.path.abspath(sys.argv[1])), indent=1))
    else:
        main()
