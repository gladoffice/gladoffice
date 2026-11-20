# SPDX-License-Identifier: Apache-2.0
"""
Development only: writes the golden expectations of the Chinese G2P
(packages/tts/tests/fixtures/g2p-zh.json) from misaki's ZHG2P(version="1.1"), configured
to use the same data and the same segmentation mode as our TypeScript port:

- jieba with our trimmed dictionary (packages/tts/files/zh/dict.txt) and no HMM;
- pypinyin's default data only (misaki's large_pinyin load is switched off).

misaki is run here, never shipped (docs/spec/tts.md, 1). Run with the dev venv:

  python -I tools/tts/zh/golden.py <repo root>            write the fixture
  python -I tools/tts/zh/golden.py <repo root> --stock    compare with stock misaki

The cases are in cases.json next to this file. A case may carry:
- "as": the reading we give the text on purpose (our number rules); the expectation is
  misaki's output for that reading, and misaki's own output for the text is kept as "misaki";
- "fix": [old, new] replacements applied to misaki's output (our tone fixes, checked by hand);
- "reason": why we differ (required with "as" or "fix").
"""
import functools
import json
import os
import sys
import warnings

warnings.filterwarnings('ignore')

ROOT = os.path.abspath(sys.argv[1])
STOCK = '--stock' in sys.argv
HERE = os.path.join(ROOT, 'tools/tts/zh')
FILES = os.path.join(ROOT, 'packages/tts/files/zh')
FIXTURE = os.path.join(ROOT, 'packages/tts/tests/fixtures/g2p-zh.json')

import jieba
import jieba.posseg as psg

jieba.dt.tmp_dir = os.environ.get('JIEBA_CACHE_DIR')

if not STOCK:
    jieba.set_dictionary(os.path.join(FILES, 'dict.txt'))
    jieba.initialize()
    psg.dt.load_word_tag(open(os.path.join(FILES, 'dict.txt'), 'rb'))
    psg.lcut = lambda s, HMM=False: list(psg.dt.cut(s, HMM=False))
    jieba.cut_for_search = functools.partial(jieba.dt.cut_for_search, HMM=False)
    import misaki.zh_frontend as zf
    zf.large_pinyin.load = lambda: None

from misaki import en, zh
from pypinyin import lazy_pinyin, Style

english = en.G2P(trf=False, british=False, fallback=None)
recorded = {}


def en_callable(text):
    phonemes = english(text)[0]
    recorded[text] = phonemes
    return phonemes


g2p = zh.ZHG2P(version='1.1', en_callable=en_callable)


def run(text):
    return g2p(text)[0]


def check_data():
    """our syllables equal pypinyin's for every phrase and character we ship"""
    def syl(word):
        i = lazy_pinyin(word, style=Style.INITIALS, neutral_tone_with_five=True)
        f = lazy_pinyin(word, style=Style.FINALS_TONE3, neutral_tone_with_five=True)
        return ' '.join(a + '-' + b for a, b in zip(i, f))
    bad = 0
    for name in ('phrases.txt', 'chars.txt'):
        for line in open(os.path.join(FILES, name), encoding='utf-8'):
            word, ours = line.rstrip('\n').split('\t')
            if syl(word) != ours and word not in g2p.frontend.phrases_dict and word != '地':
                bad += 1
                if bad < 20:
                    print('syllable mismatch', name, word, ours, syl(word))
    print('data check:', 'ok' if not bad else f'{bad} mismatches')


def main():
    cases = json.load(open(os.path.join(HERE, 'cases.json'), encoding='utf-8'))
    if STOCK:
        fixture = json.load(open(FIXTURE, encoding='utf-8'))
        expected = {c['text']: c['expected'] for c in fixture['cases']}
        differ = []
        for c in fixture['cases']:
            got = run(c['text'])
            if got != c['expected']:
                differ.append((c['cat'], c['text'], c['expected'], got, 'reason' in c))
        print(f'stock misaki differs from ours on {len(differ)} of {len(expected)} sentences')
        print(f'  of which intentional (fixture reason): {sum(1 for d in differ if d[4])}')
        for cat, text, ours, got, intended in differ:
            print(f'[{cat}]{" (intended)" if intended else ""} {text}\n  ours : {ours}\n  stock: {got}')
        return
    check_data()
    out = []
    for cat, items in cases.items():
        for item in items:
            c = item if isinstance(item, dict) else {'text': item}
            recorded.clear()
            misaki_out = run(c['text'])
            entry = {'cat': cat, 'text': c['text']}
            expected = misaki_out
            if 'as' in c:
                expected = run(c['as'])
            for old, new in c.get('fix', []):
                assert old in expected, (c['text'], old, expected)
                expected = expected.replace(old, new)
            entry['expected'] = expected
            if expected != misaki_out:
                assert c.get('reason'), ('a difference needs a reason', c['text'])
                entry['misaki'] = misaki_out
                entry['reason'] = c['reason']
                if 'as' in c:
                    entry['as'] = c['as']
            if recorded:
                entry['en'] = dict(recorded)
            out.append(entry)
    os.makedirs(os.path.dirname(FIXTURE), exist_ok=True)
    with open(FIXTURE, 'w', encoding='utf-8') as f:
        json.dump({
            'about': 'Golden expectations of the Chinese G2P, written by tools/tts/zh/golden.py '
                     'from misaki ZHG2P(version="1.1") with our data (do not edit by hand).',
            'cases': out,
        }, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print(f'{len(out)} cases, {sum(1 for e in out if "reason" in e)} intentional differences')


main()
