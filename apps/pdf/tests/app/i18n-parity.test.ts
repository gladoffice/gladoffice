// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANGS } from '@gladoffice/i18n';
import en from '@/locales/en.json';

function leaves(obj: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof obj !== 'object' || obj === null) return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (typeof v === 'string') out.set(prefix + k, v);
    else for (const [kk, vv] of leaves(v, `${prefix}${k}.`)) out.set(kk, vv);
  }
  return out;
}

const placeholders = (s: string) =>
  [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!).sort();
const locales = join(process.cwd(), 'src', 'locales');

function expectLabels(keys: string[]): void {
  for (const lng of LANGS) {
    const bundle = leaves(JSON.parse(readFileSync(join(locales, `${lng}.json`), 'utf8')));
    for (const key of keys) {
      expect(bundle.get(key), `${lng}: ${key}`).toEqual(expect.any(String));
      expect(bundle.get(key)!.trim(), `${lng}: ${key}`).not.toBe('');
    }
  }
}

describe('UI languages', () => {
  it('has one dictionary per GladOffice language and nothing else', () => {
    const files = readdirSync(locales)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .sort();
    expect(files).toEqual([...LANGS].sort());
  });

  it('every dictionary provides the CJK glyph preference labels', () => {
    expectLabels(['cjkRegion', 'cjkAuto', 'cjkSC', 'cjkTC', 'cjkJP'].map((key) => `file.${key}`));
  });

  it('every dictionary provides the image and visual signature tool labels', () => {
    expectLabels([
      'imageTools.crop',
      'imageTools.cutout',
      'imageTools.opacity',
      'imageTools.cropHint',
      'imageTools.preview',
      'imageTools.cropSelection',
      'imageTools.topLeft',
      'imageTools.topRight',
      'imageTools.bottomLeft',
      'imageTools.bottomRight',
      'imageTools.tolerance',
      'imageTools.opacityValue',
      'imageTools.unavailable',
      'quickSign.blackAndWhite',
      'quickSign.fillField',
      'quickSign.visualHint',
    ]);
  });

  it('every dictionary provides the derived page tool labels', () => {
    expectLabels([
      'ribbon.layout.reverse',
      'ribbon.layout.pageSize',
      'ribbon.layout.nup',
      'ribbon.layout.splitGrid',
      'pageTools.paperHint',
      'pageTools.letter',
      'pageTools.legal',
      'pageTools.nupHint',
      'pageTools.perSheet',
      'pageTools.direction',
      'pageTools.horizontal',
      'pageTools.vertical',
      'pageTools.separator',
      'pageTools.countError',
      'pageTools.gridHint',
      'pageTools.perPage',
      'pageTools.splitCount',
      'pageTools.openResult',
      'pageTools.preview',
      'pageTools.orientation',
      'pageTools.portrait',
      'pageTools.landscape',
      'pageTools.formsHint',
    ]);
  });

  it('every dictionary provides the reading view labels', () => {
    expectLabels([
      'view.resizeSidebar',
      'view.night',
      'view.collapseRibbon',
      'view.expandRibbon',
      'view.facingPages',
      'view.headingOutline',
    ]);
  });

  it('every dictionary provides the XFA warning labels', () => {
    expectLabels([
      'forms.xfa.title',
      'forms.xfa.openMessage',
      'forms.xfa.saveTitle',
      'forms.xfa.saveMessage',
      'forms.xfa.continueSave',
    ]);
  });
});

describe.each(LANGS.filter((lang) => lang !== 'en'))('locale %s', (lng) => {
  const file = join(locales, `${lng}.json`);
  it('every dictionary has every English key with the same placeholders', () => {
    expect(existsSync(file), `${lng}.json is missing`).toBe(true);
    const bundle = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    const a = leaves(en);
    const b = leaves(bundle);
    expect([...a.keys()].filter((k) => !b.has(k))).toEqual([]);
    expect([...b.keys()].filter((k) => !a.has(k))).toEqual([]);
    const badPlaceholders = [...a]
      .filter(([k, v]) => placeholders(v).join() !== placeholders(b.get(k)!).join())
      .map(([k]) => k);
    expect(badPlaceholders).toEqual([]);
    const empty = [...b].filter(([, v]) => !v.trim()).map(([k]) => k);
    expect(empty).toEqual([]);
  });
});

describe('branding', () => {
  it('names no other product in any language', () => {
    for (const lng of LANGS) {
      const text = readFileSync(join(locales, `${lng}.json`), 'utf8');
      expect(text, lng).not.toMatch(/one ?true ?pdf|genoffice|genspark/i);
    }
  });
});
