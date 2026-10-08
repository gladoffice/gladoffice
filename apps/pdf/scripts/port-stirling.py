#!/usr/bin/env python3
"""One-off port of Stirling PDF's pdfTextEditor core into src/engine/text.

Usage: python3 scripts/port-stirling.py /path/to/stirling-pdf
Re-runnable: it overwrites the ported files (local modifications are lost),
so it is only meant for the initial import and for re-syncing on purpose.
"""
import os
import re
import subprocess
import sys

SRC_ROOT = sys.argv[1] if len(sys.argv) > 1 else '~/githubprojects/stirling-pdf'
EDITOR = os.path.join(SRC_ROOT, 'frontend/editor/src/core/tools/pdfTextEditor')
UTILS = os.path.join(SRC_ROOT, 'frontend/editor/src/core/utils')
PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEST = os.path.join(PROJECT, 'src/engine/text')
TEST_DEST = os.path.join(PROJECT, 'tests/engine/text')

commit = subprocess.run(['git', '-C', SRC_ROOT, 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True).stdout.strip() or 'unknown'
HEADER = (
    '// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.\n'
    f'// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit {commit}).\n'
)

CORE_DIRS = ['charcode', 'commands', 'model', 'pdfdoc', 'pdfium', 'store', 'util']
CORE_FILES = ['types.ts']

REWRITES = [
    (re.compile(r"@app/tools/pdfTextEditor/"), '@/engine/text/'),
    (re.compile(r"@app/services/pdfiumService"), '@/engine/text/pdfiumShim'),
    (re.compile(r"@app/utils/pdfiumBitmapUtils"), '@/engine/text/pdfiumBitmapUtils'),
    (re.compile(r"@app/constants/app"), '@/engine/text/config'),
]


def port_file(src, dst):
    with open(src, encoding='utf-8') as f:
        text = f.read()
    for pattern, repl in REWRITES:
        text = pattern.sub(repl, text)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, 'w', encoding='utf-8') as f:
        f.write(HEADER + text)


count = 0
for d in CORE_DIRS:
    for root, _dirs, files in os.walk(os.path.join(EDITOR, d)):
        for name in files:
            if not name.endswith(('.ts', '.tsx', '.css')):
                continue
            rel = os.path.relpath(os.path.join(root, name), EDITOR)
            port_file(os.path.join(root, name), os.path.join(DEST, rel))
            count += 1
for name in CORE_FILES:
    port_file(os.path.join(EDITOR, name), os.path.join(DEST, name))
    count += 1
port_file(os.path.join(UTILS, 'pdfiumBitmapUtils.ts'), os.path.join(DEST, 'pdfiumBitmapUtils.ts'))
count += 1

# Tests: everything except Stirling-only transport coverage.
SKIP_TESTS = {'BackendResolver.test.ts'}
for name in os.listdir(os.path.join(EDITOR, '__tests__')):
    if not name.endswith('.ts') or name in SKIP_TESTS:
        continue
    port_file(os.path.join(EDITOR, '__tests__', name), os.path.join(TEST_DEST, name))
    count += 1

with open(os.path.join(DEST, 'NOTICE.md'), 'w', encoding='utf-8') as f:
    f.write(f"""# Notice

The files in this directory (except `pdfiumShim.ts`, `config.ts`, `session.ts`
and `NOTICE.md`) are derived from the `pdfTextEditor` module of
[Stirling PDF](https://github.com/Stirling-Tools/stirling-pdf)
(`frontend/editor/src/core/tools/pdfTextEditor`, commit `{commit}`),
Copyright (c) Stirling PDF contributors, MIT License.

They were imported by `scripts/port-stirling.py` and then adapted:

- imports point at GladOffice PDF's engine (`@/engine/text/...`),
- the Spring-backend charcode strategy was removed (client strategies only),
- `EditorDocument` borrows the document handle from `PdfDocument`,
- font sources (fallback font, installed fonts) come from `config.ts` instead of URLs and browser-only APIs.
""")
print(f'ported {count} files from commit {commit} into {DEST} and {TEST_DEST}')
