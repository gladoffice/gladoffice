# SPDX-License-Identifier: Apache-2.0
"""Dev-time only: phonemize the test sentences with misaki and tokenize them like kokoro.

Usage: <venv>/bin/python -I phonemize.py <build-dir>
Reads <build-dir>/dl-upstream/config.json (the kokoro vocab) and writes <build-dir>/jobs/sentences.json.
misaki (and its espeak-ng fallback) is used here only; it is never shipped.

Tokenization follows kokoro (KPipeline / KModel.forward): every phoneme character found in
config.json's vocab becomes its id, characters not in the vocab are dropped, the sequence is
cut to 510 ids and padded with 0 at both ends. The style vector is voices[len(phonemes)]
(voice files are float32 [510, 1, 256]); speed is 1.
"""
import json
import os
import sys

from misaki import en, espeak, zh

ZH = [
    "欢迎使用 GladOffice，这是一个完全离线的办公套件。",
    "2026年11月18日，气温15度，十一月的天气很舒服。",
    "你今天下午有空吗？我们一起检查一下这份报告好不好？",
]
EN = [
    "The old lighthouse keeper climbed the stairs one last time, watching the storm roll in from the sea.",
    "On March 3, 2026, sales rose by 42.5% to $1.2 million.",
    "Have you saved the presentation, or would you like me to read it aloud first?",
]
# Voice-picking probe (all zh voices): one neutral sentence.
PROBE_ZH = "今天的会议改到下午三点，请大家提前准备好材料。"


def tokenize(ph, vocab):
    ids = [vocab[c] for c in ph if c in vocab]
    dropped = sorted({c for c in ph if c not in vocab})
    ids = ids[:510]
    return [0] + ids + [0], dropped


def main():
    root = os.path.abspath(sys.argv[1])
    vocab = json.load(open(os.path.join(root, "dl-upstream", "config.json"), encoding="utf-8"))["vocab"]
    fallback = espeak.EspeakFallback(british=False)
    g2p_en = en.G2P(trf=False, british=False, fallback=fallback)
    g2p_zh = zh.ZHG2P(version="1.1", en_callable=lambda s: g2p_en(s)[0])

    def zh_ph(t):
        r = g2p_zh(t)
        return r[0] if isinstance(r, tuple) else r

    out = []
    for lang, texts, fn in [("zh", ZH, zh_ph), ("en", EN, lambda t: g2p_en(t)[0])]:
        for n, t in enumerate(texts, 1):
            ph = fn(t)
            ids, dropped = tokenize(ph, vocab)
            out.append(dict(lang=lang, n=n, text=t, ph=ph, ids=ids, dropped=dropped))
    ph = zh_ph(PROBE_ZH)
    ids, dropped = tokenize(ph, vocab)
    out.append(dict(lang="zh", n=0, text=PROBE_ZH, ph=ph, ids=ids, dropped=dropped))
    os.makedirs(os.path.join(root, "jobs"), exist_ok=True)
    json.dump(out, open(os.path.join(root, "jobs", "sentences.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for x in out:
        print(x["lang"], x["n"], len(x["ids"]) - 2, x["dropped"], "|", x["ph"])


if __name__ == "__main__":
    main()
