# SPDX-License-Identifier: Apache-2.0
import os
import tempfile
import unittest
import hashlib
import json
import zipfile
from pathlib import Path

from fontTools.ttLib import TTFont
from slice import HOSTED, ROOT, build_family, codepoints, hosted_slug, complete_ranges, slice_font, unshare, verified_download


class SliceTests(unittest.TestCase):
    def test_a_new_family_goes_on_the_open_font_site(self):
        # docs/spec/architecture.md, Fonts site: font0 keeps its families, new ones go to font1
        self.assertEqual(hosted_slug('wenkaitc'), 'font1-wenkaitc')
        self.assertEqual(hosted_slug('font1-wenkaitc'), 'font1-wenkaitc')
        self.assertEqual(hosted_slug('xiaolaisc', {'slug': 'xiaolaisc'}), 'xiaolaisc')

    def test_slices_preserve_pinned_cmaps(self):
        # SHA-256 of sorted, big-endian uint32 code points from the pinned
        # original TTF cmaps. Both weights of each multi-weight family agree.
        expected = {
            'gladofficewenkaigb': (46926, '15363d2dd35d1fe8051e254f5ccede270ca9b3e4dfed62e0dba0fdfa2a3062d0'),
            'gladofficejoysans': (9440, '1b06545e4e6f97be0cfc1bcab16bdd9e34157df0ed4bf427772ae37b8dfb92e7'),
            'zhuquefangsong': (12882, '274ede2aebcf1fab31c24241846389413b4a850d29c170fe8e372b1acef04211'),
            'resourcehanroundedcn': (30887, '976e37f897170e3d9f117732cb5652c9bf50fb4656e7f071cf9a0c68bf5c120e'),
            'font1-fusionpixel12px': (38213, '6c363863bd131902bceb28bfab9dc2fa06db75560f807618473e3ce223460b1d'),
            'font1-allo': (831, 'da1ab34725f9b88c7c880abb73a60a8fff445b1aad3d8657dd0f50aa96468cb7'),
            'font1-geistserif': (465, 'b8ba2f79b56e5a5fd09521e28749dbc9f83b4650c6b37abbc4bc5bcae500faae'),
            'font1-maplemono': (1964, '03c3ce12f90c7fb99dea742714d2306dac1a75ae93776902152f6e9649912b45'),
        }
        for slug, (count, digest) in expected.items():
            with self.subTest(family=slug):
                directory = HOSTED / slug
                data = json.loads((directory / 'faces.json').read_text())
                coverage = {}
                for face in data['faces']:
                    with TTFont(directory / face['file']) as font:
                        points = set(font.getBestCmap())
                        # Layout closure can retain extra mapped glyphs. Only
                        # characters admitted by CSS are usable from this slice.
                        coverage.setdefault(face['weight'][0], set()).update(
                            points & codepoints(data['ranges'][face['r']]))
                        if slug.startswith('gladoffice'):
                            for record in font['name'].names:
                                if record.nameID in (1, 2, 3, 4, 6, 16, 17, 18, 21, 22, 25):
                                    self.assertNotRegex(record.toUnicode(),
                                                        'LXGW|Smiley|霞鹜|霞鶩|落霞孤鹜|落霞孤鶩|得意黑')
                for weight, points in coverage.items():
                    with self.subTest(weight=weight):
                        self.assertEqual(len(points), count)
                        encoded = b''.join(cp.to_bytes(4, 'big') for cp in sorted(points))
                        self.assertEqual(hashlib.sha256(encoded).hexdigest(), digest)

    def test_ranges_keep_reference_order_and_all_source_characters(self):
        original = ['U+20-7F', 'U+3040-309F']
        cmap = {32, 65, 0x3042, 0xAC00, 0xAC01, 0x20000}
        ranges, groups = complete_ranges(original, cmap)
        self.assertEqual(ranges[:2], original)
        self.assertEqual(set().union(*groups), cmap)
        self.assertEqual(groups[0], {32, 65})
        self.assertEqual(groups[-1], {0x20000})
        self.assertEqual(sum(map(len, groups)), len(cmap))

    def test_real_font_slicing_preserves_names_glyphs_and_is_reproducible(self):
        source = ROOT / 'packages/ui/src/fonts/Carlito-Regular.ttf'
        with tempfile.TemporaryDirectory() as directory:
            outputs = [Path(directory) / f'{i}.woff2' for i in range(2)]
            for output in outputs:
                slice_font(source, output, {32, 65, 86, 102, 105})
            self.assertEqual(outputs[0].read_bytes(), outputs[1].read_bytes())
            font = TTFont(outputs[0])
            original = TTFont(source)
            self.assertEqual(font['name'].getDebugName(6), original['name'].getDebugName(6))
            self.assertEqual(set(font.getBestCmap()), {32, 65, 86, 102, 105})
            self.assertIn('GSUB', font)
            self.assertIn('GPOS', font)
            self.assertLess(outputs[0].stat().st_size, source.stat().st_size / 10)

    def test_cached_download_must_match_pinned_hash(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'font.ttf'
            path.write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
                verified_download('https://example.invalid/font.ttf', path, '0' * 64)

    def family_fixture(self, directory):
        root = Path(directory)
        source = ROOT / 'packages/ui/src/fonts'
        license_path = root / 'OFL.txt'
        license_path.write_text('Fixture license preserved verbatim')
        fonts = []
        for weight, name in [(400, 'Carlito-Regular.ttf'), (700, 'Carlito-Bold.ttf')]:
            target = root / name
            target.write_bytes((source / name).read_bytes())
            fonts.append({'weight': weight, 'file': name,
                          'sha256': hashlib.sha256(target.read_bytes()).hexdigest()})
        profile = {'source': root.as_uri(), 'version': root.name,
                   'downloadBase': root.as_uri() + '/', 'license': 'OFL-1.1',
                   'licenseFile': 'OFL.txt', 'licenseUrl': license_path.as_uri(),
                   'licenseSha256': hashlib.sha256(license_path.read_bytes()).hexdigest(),
                   'modification': 'Test slicing and renaming'}
        family = {'name': 'Test Sans', 'slug': 'testsans', 'category': 'sans',
                  'popularity': 2000, 'subsets': ['latin'], 'fonts': fonts}
        return root, profile, family

    def test_multiple_weights_preserve_complete_cmaps_and_remove_obsolete_slices(self):
        with tempfile.TemporaryDirectory() as directory:
            root, profile, family = self.family_fixture(directory)
            output = root / 'hosted'
            font_dir = output / family['slug']
            font_dir.mkdir(parents=True)
            (font_dir / 'obsolete.woff2').write_bytes(b'obsolete')
            info = build_family(profile, family, ['U+20-7F'], output, 2)
            self.assertEqual(info['weights'], [400, 700])
            self.assertFalse((font_dir / 'obsolete.woff2').exists())
            data = json.loads((font_dir / 'faces.json').read_text())
            for asset in family['fonts']:
                covered = set()
                for face in data['faces']:
                    if face['weight'][0] != asset['weight']:
                        continue
                    with TTFont(font_dir / face['file']) as font:
                        covered.update(font.getBestCmap())
                        self.assertEqual(font['OS/2'].usWeightClass, asset['weight'])
                with TTFont(root / asset['file']) as original:
                    self.assertEqual(covered, set(original.getBestCmap()))
            self.assertEqual((font_dir / 'OFL.txt').read_bytes(), (root / 'OFL.txt').read_bytes())

    def test_a_variable_family_keeps_its_weight_range_and_hosted_axes_only(self):
        # docs/spec/fonts.md, Ten families for the picker
        archivo = HOSTED / 'archivo'
        faces = json.loads((archivo / 'faces.json').read_text())['faces']
        for axes, left in (({}, ['wght']), ({'wdth': [62, 125]}, ['wdth', 'wght'])):
            with self.subTest(axes=axes), tempfile.TemporaryDirectory() as directory:
                root, profile, family = self.family_fixture(directory)
                family['axes'] = axes
                family['fonts'] = []
                for italic in (False, True):
                    face = next(f for f in reversed(faces) if bool(f.get('italic')) == italic)
                    (root / face['file']).write_bytes((archivo / face['file']).read_bytes())
                    family['fonts'].append({'weight': [100, 900], 'file': face['file'],
                                            'sha256': face['sha256'],
                                            **({'italic': True} if italic else {})})
                info = build_family(profile, family, ['U+20-7F'], root / 'hosted', 1)
                self.assertEqual(info['weights'], list(range(100, 901, 100)))
                self.assertEqual(info.get('axes'), axes or None)
                self.assertTrue(info['italic'])
                hosted = root / 'hosted/testsans'
                built = json.loads((hosted / 'faces.json').read_text())['faces']
                self.assertEqual({bool(f.get('italic')) for f in built}, {False, True})
                for face in built:
                    self.assertEqual(face['weight'], [100, 900])
                    with TTFont(hosted / face['file']) as font:
                        self.assertEqual(sorted(a.axisTag for a in font['fvar'].axes), left)

    def test_a_family_without_han_keeps_its_other_characters_in_one_slice(self):
        with tempfile.TemporaryDirectory() as directory:
            root, profile, family = self.family_fixture(directory)
            family['fonts'] = family['fonts'][:1]
            profile['ranges'] = 'inter'
            build_family(profile, family, ['U+20-7F'], root / 'hosted', 1)
            data = json.loads((root / 'hosted/testsans/faces.json').read_text())
            self.assertEqual(len(data['ranges']), 2)
            with TTFont(root / family['fonts'][0]['file']) as original:
                covered = set().union(*(codepoints(value) for value in data['ranges']))
                self.assertLessEqual(set(original.getBestCmap()), covered)

    def test_unshare_removes_only_a_link_shared_with_another_path(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            store = root / 'store.woff2'
            store.write_bytes(b'pinned')
            store.chmod(0o444)
            linked = root / 'linked.woff2'
            os.link(store, linked)
            own = root / 'own.woff2'
            own.write_bytes(b'mine')
            for path in (linked, own, root / 'absent.woff2'):
                unshare(path)
            self.assertFalse(linked.exists())
            self.assertEqual(store.read_bytes(), b'pinned')
            self.assertEqual(own.read_bytes(), b'mine')

    def test_slicing_over_fetched_hard_links_replaces_them_and_leaves_the_store(self):
        with tempfile.TemporaryDirectory() as directory:
            root, profile, family = self.family_fixture(directory)
            store = root / 'store'
            build_family(profile, family, ['U+20-7F'], store, 2)
            checkout = root / 'checkout'
            for path in sorted(store.rglob('*')):
                target = checkout / path.relative_to(store)
                if path.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                else:
                    os.link(path, target)
                    path.chmod(0o444)
            before = {path: path.read_bytes() for path in store.rglob('*') if path.is_file()}
            build_family(profile, family, ['U+20-7F'], checkout, 2)
            for path, data in before.items():
                self.assertEqual(path.read_bytes(), data)
                self.assertFalse(os.path.samefile(path, checkout / path.relative_to(store)))

    def test_renamed_slices_replace_reserved_names_and_keep_license_records(self):
        with tempfile.TemporaryDirectory() as directory:
            root, profile, family = self.family_fixture(directory)
            family['rename'] = True
            family['fonts'] = family['fonts'][:1]
            build_family(profile, family, ['U+0-10FFFF'], root / 'hosted', 1)
            source = TTFont(root / family['fonts'][0]['file'])
            for path in (root / 'hosted/testsans').glob('*.woff2'):
                with TTFont(path) as font:
                    self.assertEqual(font['name'].getDebugName(1), 'Test Sans')
                    self.assertEqual(font['name'].getDebugName(6), 'TestSans-Regular')
                    for name in font['name'].names:
                        if name.nameID in (1, 2, 3, 4, 6, 16, 17, 18, 21, 22, 25):
                            self.assertNotIn('Carlito', name.toUnicode())
                    for name_id in (0, 7, 8, 9, 13, 14):
                        self.assertEqual(font['name'].getDebugName(name_id),
                                         source['name'].getDebugName(name_id))

    def test_archive_members_must_match_pinned_hashes(self):
        with tempfile.TemporaryDirectory() as directory:
            root, profile, family = self.family_fixture(directory)
            archive = root / 'fonts.zip'
            with zipfile.ZipFile(archive, 'w') as output:
                for asset in family['fonts']:
                    output.write(root / asset['file'], asset['file'])
            profile['archive'] = {'file': archive.name,
                                  'sha256': hashlib.sha256(archive.read_bytes()).hexdigest()}
            family['fonts'][0]['sha256'] = '0' * 64
            with self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
                build_family(profile, family, ['U+20-7F'], root / 'hosted', 1)

    def bundled_fixture(self, directory):
        root, profile, family = self.family_fixture(directory)
        family['fonts'] = family['fonts'][:1]
        licenses = {'LICENSES/one/OFL.txt': 'First component license',
                    'LICENSES/two/LICENSE.txt': 'Second component license'}
        archive = root / 'fonts.zip'
        with zipfile.ZipFile(archive, 'w') as output:
            output.write(root / family['fonts'][0]['file'], family['fonts'][0]['file'])
            for name, text in licenses.items():
                output.writestr(name, text)
        profile['archive'] = {'file': archive.name,
                              'sha256': hashlib.sha256(archive.read_bytes()).hexdigest()}
        profile['bundledLicenses'] = [
            {'file': name, 'sha256': hashlib.sha256(text.encode()).hexdigest()}
            for name, text in licenses.items()]
        return root, profile, family, licenses

    def test_bundled_licenses_follow_the_pinned_license_verbatim(self):
        # docs/spec/fonts.md, The pixel Chinese family: a font made from other fonts ships
        # their licences after its own, in the one license file every notice reads
        with tempfile.TemporaryDirectory() as directory:
            root, profile, family, licenses = self.bundled_fixture(directory)
            build_family(profile, family, ['U+20-7F'], root / 'hosted', 1)
            shipped = (root / 'hosted/testsans/OFL.txt').read_text()
            self.assertTrue(shipped.startswith('Fixture license preserved verbatim'))
            positions = [shipped.index(f'\n\n=== {name} ===\n\n{text}') for name, text in licenses.items()]
            self.assertEqual(positions, sorted(positions))

    def test_bundled_licenses_must_match_pinned_hashes(self):
        with tempfile.TemporaryDirectory() as directory:
            root, profile, family, _ = self.bundled_fixture(directory)
            profile['bundledLicenses'][1]['sha256'] = '0' * 64
            with self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
                build_family(profile, family, ['U+20-7F'], root / 'hosted', 1)
