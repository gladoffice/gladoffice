# SPDX-License-Identifier: Apache-2.0
import tempfile
import unittest
from pathlib import Path

from fontTools.ttLib import TTFont
from slice import ROOT, complete_ranges, slice_font, verified_download


class SliceTests(unittest.TestCase):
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
