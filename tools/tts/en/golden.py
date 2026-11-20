# SPDX-License-Identifier: Apache-2.0
"""Writes the English G2P golden expectations (docs/spec/tts.md, 4) with misaki.

Development time only: misaki (Apache-2.0) and its espeak-ng fallback (GPL) are never
shipped; this script only records what they say for the sentences in
golden-sentences.txt, as packages/tts/tests/fixtures/g2p-en.json.

    python3 -m venv ../tmp/tts-en/venv
    ../tmp/tts-en/venv/bin/pip install "misaki[en]==0.9.4" \
        "en_core_web_sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl"
    ../tmp/tts-en/venv/bin/python -I tools/tts/en/golden.py \
        tools/tts/en/golden-sentences.txt packages/tts/tests/fixtures/g2p-en.json
"""
import json
import sys
from importlib.metadata import version

from misaki import en, espeak


def main(src, dst):
    fallback = espeak.EspeakFallback(british=False)
    g2p = en.G2P(trf=False, british=False, fallback=fallback)
    with open(src, encoding='utf-8') as f:
        lines = [l.strip() for l in f if l.strip() and not l.startswith('#')]
    cases = []
    for text in lines:
        phonemes, tokens = g2p(text)
        cases.append({
            'text': text,
            'phonemes': phonemes,
            # the words misaki could not find in its dictionaries and sent to espeak-ng
            'fallback': [tk.text for tk in tokens if tk._.rating == 1],
        })
    out = {
        'generator': f"misaki {version('misaki')} en.G2P(trf=False, british=False, fallback=EspeakFallback)",
        'cases': cases,
    }
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write('\n')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
