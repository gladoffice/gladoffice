// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANGS } from '@gladoffice/i18n';
import { en } from '@/locales/en';

const others = import.meta.glob<{ default: Record<string, string> }>(
  ['../../src/locales/*.ts', '!../../src/locales/en.ts'],
  { eager: true },
);
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
const locales = join(process.cwd(), 'src', 'locales');

describe('UI languages', () => {
  it('has one dictionary per GladOffice language and nothing else', () => {
    const files = readdirSync(locales)
      .filter((f) => f.endsWith('.ts'))
      .map((f) => f.slice(0, -3))
      .sort();
    expect(files).toEqual([...LANGS].sort());
  });
});

describe.each(LANGS.filter((lang) => lang !== 'en'))('locale %s', (lng) => {
  it('every dictionary has every English key with the same placeholders', () => {
    const bundle = others[`../../src/locales/${lng}.ts`]?.default;
    expect(bundle, `${lng}.ts is missing`).toBeDefined();
    const keys = Object.keys(en) as (keyof typeof en)[];
    expect(keys.filter((k) => typeof bundle![k] != 'string')).toEqual([]);
    expect(Object.keys(bundle!).filter((k) => !(k in en))).toEqual([]);
    const badPlaceholders = keys.filter(
      (k) => placeholders(en[k]).join() !== placeholders(bundle![k]!).join(),
    );
    expect(badPlaceholders).toEqual([]);
    expect(keys.filter((k) => !bundle![k]!.trim())).toEqual([]);
  });
});

describe('branding', () => {
  it('names no other product in any language', () => {
    for (const lng of LANGS) {
      const text = readFileSync(join(locales, `${lng}.ts`), 'utf8');
      expect(text, lng).not.toMatch(/one ?true ?pdf|genoffice|genspark/i);
    }
  });
});
