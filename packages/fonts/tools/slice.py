# SPDX-License-Identifier: Apache-2.0
"""Slice pinned non-Google fonts; see docs/spec/fonts.md for reproduction."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from urllib.request import urlopen

from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[3]
HOSTED = ROOT / 'packages/fonts/hosted'
CACHE = Path.home() / '.cache/gladoffice-fonts/sources'

def verified_download(url, path, digest):
    path.parent.mkdir(parents=True, exist_ok=True)
    data = path.read_bytes() if path.exists() else urlopen(url).read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f'SHA-256 mismatch: {path}; remove it and fetch the pinned source again')
    path.write_bytes(data)
    return path


def codepoints(css_range):
    result = set()
    for part in css_range.split(','):
        bounds = part.strip().upper().removeprefix('U+').split('-')
        lo = int(bounds[0].replace('?', '0'), 16)
        hi = int(bounds[-1].replace('?', 'F'), 16)
        result.update(range(lo, hi + 1))
    return result


def unicode_range(points):
    spans = []
    for cp in sorted(points):
        if spans and spans[-1][1] + 1 == cp:
            spans[-1][1] = cp
        else:
            spans.append([cp, cp])
    return ','.join(f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}' for a, b in spans)


def complete_ranges(reference, cmap):
    """Keep Google's table unchanged; cover remaining characters in small blocks."""
    ranges = list(reference)
    groups = [codepoints(value) & cmap for value in ranges]
    remaining = sorted(cmap - set().union(*groups))
    blocks = {}
    for cp in remaining:
        blocks.setdefault(cp // 256, set()).add(cp)
    for group in blocks.values():
        ranges.append(unicode_range(group))
        groups.append(group)
    return ranges, groups


def slice_font(source, output, points):
    # fontTools.subset is the pyftsubset entry point. Keep all layout closures,
    # including vertical alternates, proportional spacing and kerning if present.
    result = subprocess.run([
        sys.executable, '-m', 'fontTools.subset', str(source),
        f'--output-file={output}', '--flavor=woff2',
        '--unicodes=' + ','.join(f'{cp:X}' for cp in sorted(points)),
        '--layout-features=*', '--legacy-kern', '--name-IDs=*',
        '--name-languages=*', '--name-legacy', '--notdef-outline',
        '--recommended-glyphs', '--no-recalc-timestamp',
    ], capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(result.stderr)


def build_family(profile, family, reference, output, jobs):
    source = verified_download(profile['downloadBase'] + family['file'],
                               CACHE / profile['version'] / family['file'], family['sha256'])
    license_path = verified_download(profile['licenseUrl'],
                                    CACHE / profile['version'] / profile['licenseFile'],
                                    profile['licenseSha256'])
    with TTFont(source) as font:
        cmap = set(font.getBestCmap())
    ranges, groups = complete_ranges(reference, cmap)
    directory = output / family['slug']
    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gladoffice-font-slices-') as temporary:
        def build(item):
            index, points = item
            path = Path(temporary) / f'{index}.woff2'
            slice_font(source, path, points)
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            return {'weight': [family['weight']] * 2, 'file': digest[:16] + '.woff2',
                    'sha256': digest, 'r': index}, path

        with ThreadPoolExecutor(max_workers=jobs) as pool:
            built = list(pool.map(build, ((i, g) for i, g in enumerate(groups) if g)))
        faces = []
        for face, path in built:
            shutil.copyfile(path, directory / face['file'])
            faces.append(face)
        keep = {face['file'] for face in faces}
        for path in directory.glob('*.woff2'):
            if path.name not in keep:
                path.unlink()
    shutil.copyfile(license_path, directory / profile['licenseFile'])
    (directory / 'faces.json').write_text(json.dumps({'ranges': ranges, 'faces': faces},
                                                  separators=(',', ':')) + '\n')
    size = sum((directory / name).stat().st_size for name in keep)
    print(f"{family['name']}: {len(keep)} files, {size} bytes, {len(cmap)} code points", flush=True)
    return {
        'slug': family['slug'], 'category': family['category'],
        'popularity': family['popularity'], 'weights': [family['weight']],
        'subsets': sorted(family['subsets']), 'license': profile['license'],
        'licenseFile': profile['licenseFile'], 'files': len(keep), 'bytes': size,
        'source': {'url': profile['source'], 'version': profile['version'],
                   'file': family['file'], 'sha256': family['sha256'],
                   'modification': profile['modification']},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('profile', type=Path)
    parser.add_argument('--output', type=Path, default=HOSTED)
    parser.add_argument('--jobs', type=int, default=2)
    args = parser.parse_args()
    profile = json.loads(args.profile.read_text())
    reference = json.loads((HOSTED / 'notosanssc/faces.json').read_text())['ranges']
    manifest_path = args.output / 'manifest.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {
        'version': 1, 'families': {}}
    for family in profile['families']:
        manifest['families'][family['name']] = build_family(
            profile, family, reference, args.output, args.jobs)
    # Preserve other families' order and compact, one-family-per-line formatting.
    lines = [json.dumps(name) + ':' + json.dumps(info, separators=(',', ':'))
             for name, info in manifest['families'].items()]
    manifest_path.write_text('{"version":1,"families":{\n' + ',\n'.join(lines) + '\n}}\n')


if __name__ == '__main__':
    main()
