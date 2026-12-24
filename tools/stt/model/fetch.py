# SPDX-License-Identifier: Apache-2.0
"""Download the speech-to-text sources at pinned revisions and check their SHA-256.

Usage: python3 -I fetch.py <dl-dir> [model ...]   (models: base small large-v3-turbo)

Downloaded files are data only: nothing here imports or runs them.
"""
import hashlib
import os
import sys
import urllib.request

UA = 'model-fetch/1.0'
WHISPER_REV = '86098128c0b4f24f0e2aa2994de830614b474227'  # openai/whisper, 2026-08-31
SILERO_REV = '446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4'  # snakers4/silero-vad, 2026-11-26
OPENAI = 'https://openaipublic.azureedge.net/main/whisper/models'
RAW = 'https://raw.githubusercontent.com'

# name -> (url, sha256); OpenAI names each checkpoint's folder by its SHA-256
FILES = {
    'base.pt': (f'{OPENAI}/ed3a0b6b1c0edf879ad9b11b1af5a0e6ab5db9205f891f668f8b0e6c6326e34e/base.pt',
                'ed3a0b6b1c0edf879ad9b11b1af5a0e6ab5db9205f891f668f8b0e6c6326e34e'),
    'small.pt': (f'{OPENAI}/9ecf779972d90ba49c06d968637d720dd632c55bbf19d441fb42bf17a411e794/small.pt',
                 '9ecf779972d90ba49c06d968637d720dd632c55bbf19d441fb42bf17a411e794'),
    'large-v3-turbo.pt': (f'{OPENAI}/aff26ae408abcba5fbf8813c21e62b0941638c5f6eebfb145be0c9839262a19a/large-v3-turbo.pt',
                          'aff26ae408abcba5fbf8813c21e62b0941638c5f6eebfb145be0c9839262a19a'),
    'multilingual.tiktoken': (f'{RAW}/openai/whisper/{WHISPER_REV}/whisper/assets/multilingual.tiktoken',
                              'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126'),
    'mel_filters.npz': (f'{RAW}/openai/whisper/{WHISPER_REV}/whisper/assets/mel_filters.npz',
                        '7450ae70723a5ef9d341e3cee628c7cb0177f36ce42c44b7ed2bf3325f0f6d4c'),
    'LICENSE-whisper.txt': (f'{RAW}/openai/whisper/{WHISPER_REV}/LICENSE',
                            'b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d'),
    'silero_vad.onnx': (f'{RAW}/snakers4/silero-vad/{SILERO_REV}/src/silero_vad/data/silero_vad.onnx',
                        'f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31'),
    'LICENSE-silero-vad.txt': (f'{RAW}/snakers4/silero-vad/{SILERO_REV}/LICENSE',
                               '2e63e9a38b6e8fc0c7bc37ce174caca1862870856c6daf5697cfb785e925520b'),
}

# whisper/__init__.py at WHISPER_REV: each model's cross-attention heads that follow the
# audio's timing (gzip + base85 of a bool [layers, heads] array)
ALIGNMENT_HEADS = {
    'base': b'ABzY8KQ!870{>%RzyTQH3`Q^yNP!>##QT-<FaQ7m',
    'small': b'ABzY8DmU6=0{>%Rpa?J`kvJ6qF(V^F86#Xh7JUGMK}P<N0000',
    'large-v3-turbo': b'ABzY8j^C+e0{>%RARaKHP%t(lGR*)0g!tONPyhe`',
}


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def verify(dl, name):
    want = FILES[name][1]
    got = sha256(os.path.join(dl, name))
    if want and got != want:
        raise SystemExit(f'{name}: SHA-256 {got}, expected {want}')
    return got


def main():
    dl = os.path.abspath(sys.argv[1])
    models = sys.argv[2:] or ['base', 'small']
    os.makedirs(dl, exist_ok=True)
    names = [n for n in FILES if not n.endswith('.pt')] + [f'{m}.pt' for m in models]
    for name in names:
        path = os.path.join(dl, name)
        if not os.path.exists(path):
            req = urllib.request.Request(FILES[name][0], headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=600) as r, open(path + '.part', 'wb') as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            os.replace(path + '.part', path)
        print(name, verify(dl, name))


if __name__ == '__main__':
    main()
