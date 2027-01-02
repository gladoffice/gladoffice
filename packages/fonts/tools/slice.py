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
from zipfile import ZipFile

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[3]
HOSTED = ROOT / 'packages/fonts/hosted'
CACHE = Path.home() / '.cache/gladoffice-fonts/sources'
# the font site new families go to: NEW_FONT_SITE in packages/fonts/src/sites.mjs
# (docs/spec/architecture.md, Fonts site)
NEW_FONT_SITE = 1


def hosted_slug(slug, existing=None):
    """A family's folder: the one it has (`existing`, its manifest record), else `slug` on the
    open font site, `font<N>-<slug>`, so a new family never lands on a full site."""
    if existing:
        return existing['slug']
    if slug.startswith(f'font{NEW_FONT_SITE}-'):
        return slug
    return f'font{NEW_FONT_SITE}-{slug}'


def unshare(path):
    """Removes `path` when it is a hard link shared with another path. Fetched files are
    links to one read-only store (tools/packs/README.md): writing into one fails, or, as
    root, changes it in every worktree."""
    if path.is_file() and path.stat().st_nlink > 1:
        path.unlink()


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


def complete_ranges(reference, cmap, block=256):
    """Keep Google's table unchanged; cover remaining characters in blocks of `block`."""
    ranges = list(reference)
    groups = [codepoints(value) & cmap for value in ranges]
    remaining = sorted(cmap - set().union(*groups))
    blocks = {}
    for cp in remaining:
        blocks.setdefault(cp // block, set()).add(cp)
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


def archive_member(archive_path, asset):
    """The bytes of `asset['file']` in the release archive, checked against its pin."""
    if archive_path.suffix == '.zip':
        with ZipFile(archive_path) as package:
            data = package.read(asset['file'])
    else:
        data = subprocess.run(['7z', 'x', '-so', str(archive_path), asset['file']],
                              check=True, capture_output=True).stdout
    if hashlib.sha256(data).hexdigest() != asset['sha256']:
        raise ValueError(f'SHA-256 mismatch: {asset["file"]} in {archive_path}')
    return data


def hosted_axes(source, axes, directory):
    """`source` with no variable axes but `wght` and the hosted `axes`: the others are pinned to
    their defaults, as Google pins the axes a request does not name."""
    with TTFont(source, recalcTimestamp=False) as font:
        found = [axis.axisTag for axis in font['fvar'].axes] if 'fvar' in font else []
        pinned = {tag: None for tag in found if tag != 'wght' and tag not in axes}
        if not pinned:
            return source
        target = directory / f'{source.stem}-axes.ttf'
        instantiateVariableFont(font, pinned).save(target)
        return target


def named_weights(fonts):
    """The weights the picker offers: a variable file's range gives every hundred in it."""
    weights = set()
    for asset in fonts:
        weight = asset['weight']
        weights.update(range(weight[0], weight[1] + 1, 100) if isinstance(weight, list)
                       else [weight])
    return sorted(weights)


def build_family(profile, family, reference, output, jobs):
    cache = CACHE / profile['source'].rstrip('/').split('/')[-1] / profile['version']
    license_path = verified_download(profile['licenseUrl'],
                                    cache / profile['licenseFile'],
                                    profile['licenseSha256'])
    archive = profile.get('archive')
    if archive:
        archive_path = verified_download(profile['downloadBase'] + archive['file'],
                                         cache / archive['file'], archive['sha256'])
    # A font made from other fonts ships their licences (`bundledLicenses`, pinned archive
    # members) after its own, each under a `=== <archive path> ===` line, in the one license
    # file (OFL texts hold lines of hyphens themselves).
    license_text = license_path.read_bytes()
    for asset in profile.get('bundledLicenses', []):
        license_text += (f'\n\n=== {asset["file"]} ===\n\n'.encode()
                         + archive_member(archive_path, asset))
    sources = []
    for asset in family['fonts']:
        source = cache / Path(asset['file']).name
        if archive:
            source.write_bytes(archive_member(archive_path, asset))
        else:
            source = verified_download(profile['downloadBase'] + asset['file'],
                                       source, asset['sha256'])
        with TTFont(source) as font:
            sources.append((asset, source, set(font.getBestCmap())))
    cmap = set().union(*(points for _, _, points in sources))
    # a family without Han has few characters outside its table: one slice holds them
    block = 0x110000 if profile.get('ranges') else 256
    ranges, groups = complete_ranges(reference, cmap, block)
    directory = output / family['slug']
    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gladoffice-font-slices-') as temporary:
        prepared = []
        for asset, source, points in sources:
            if family.get('rename'):
                with TTFont(source, recalcTimestamp=False) as font:
                    name = family['name']
                    style = font['name'].getDebugName(17) or font['name'].getDebugName(2)
                    full = name + ' ' + style
                    postscript = name.replace(' ', '') + '-' + style.replace(' ', '')
                    # Replace every localized naming record, but retain copyright,
                    # trademark, author and license records exactly as supplied.
                    names = {1: name if style in ('Regular', 'Bold') else full,
                             2: style if style in ('Regular', 'Bold') else 'Regular',
                             3: postscript, 4: full, 6: postscript,
                             16: name, 17: style, 18: full, 21: name, 22: style,
                             25: name.replace(' ', '')}
                    for record in font['name'].names:
                        if record.nameID in names:
                            record.string = names[record.nameID].encode(record.getEncoding())
                    source = Path(temporary) / source.name
                    font.save(source)
            source = hosted_axes(source, family.get('axes', {}), Path(temporary))
            prepared.extend((asset, source, i, group & points)
                            for i, group in enumerate(groups) if group & points)

        def build(item):
            asset, source, index, points = item
            path = Path(temporary) / f'{source.stem}-{index}.woff2'
            slice_font(source, path, points)
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            weight = asset['weight']
            return {'weight': weight if isinstance(weight, list) else [weight] * 2,
                    **({'italic': True} if asset.get('italic') else {}),
                    'file': digest[:16] + '.woff2', 'sha256': digest, 'r': index}, path

        with ThreadPoolExecutor(max_workers=jobs) as pool:
            built = list(pool.map(build, prepared))
        faces = []
        for face, path in built:
            unshare(directory / face['file'])
            shutil.copyfile(path, directory / face['file'])
            faces.append(face)
        keep = {face['file'] for face in faces}
        for path in directory.glob('*.woff2'):
            if path.name not in keep:
                path.unlink()
    unshare(directory / profile['licenseFile'])
    (directory / profile['licenseFile']).write_bytes(license_text)
    unshare(directory / 'faces.json')
    (directory / 'faces.json').write_text(json.dumps({'ranges': ranges, 'faces': faces},
                                                  separators=(',', ':')) + '\n')
    size = sum((directory / name).stat().st_size for name in keep)
    print(f"{family['name']}: {len(keep)} files, {size} bytes, {len(cmap)} code points", flush=True)
    return {
        'slug': family['slug'], 'category': family['category'],
        'popularity': family['popularity'], 'weights': named_weights(family['fonts']),
        'subsets': sorted(family['subsets']),
        **({'axes': family['axes']} if family.get('axes') else {}),
        **({'italic': True} if any(asset.get('italic') for asset in family['fonts']) else {}),
        'license': profile['license'],
        'licenseFile': profile['licenseFile'], 'files': len(keep), 'bytes': size,
        'source': {'url': profile['source'], 'version': profile['version'],
                   'files': family['fonts'],
                   'modification': profile['modification']},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('profile', type=Path)
    parser.add_argument('--output', type=Path, default=HOSTED)
    parser.add_argument('--jobs', type=int, default=2)
    args = parser.parse_args()
    profile = json.loads(args.profile.read_text())
    table = profile.get('ranges', 'notosanssc')
    reference = json.loads((HOSTED / table / 'faces.json').read_text())['ranges']
    manifest_path = args.output / 'manifest.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {
        'version': 1, 'families': {}}
    for family in profile['families']:
        slug = hosted_slug(family['slug'], manifest['families'].get(family['name']))
        manifest['families'][family['name']] = build_family(
            profile, {**family, 'slug': slug}, reference, args.output, args.jobs)
    # Preserve other families' order and compact, one-family-per-line formatting.
    lines = [json.dumps(name) + ':' + json.dumps(info, separators=(',', ':'))
             for name, info in manifest['families'].items()]
    unshare(manifest_path)
    manifest_path.write_text('{"version":1,"families":{\n' + ',\n'.join(lines) + '\n}}\n')


if __name__ == '__main__':
    main()
