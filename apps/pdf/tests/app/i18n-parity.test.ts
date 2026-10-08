import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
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

const placeholders = (s: string) => [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!).sort();

describe.each(['fr', 'zh-CN', 'zh-TW'])('locale %s', (lng) => {
  const file = join(process.cwd(), 'src', 'locales', `${lng}.json`);
  it('exists with exactly the English keys and placeholders', () => {
    expect(existsSync(file), `${lng}.json is missing`).toBe(true);
    const bundle = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    const a = leaves(en);
    const b = leaves(bundle);
    expect([...a.keys()].filter((k) => !b.has(k))).toEqual([]);
    expect([...b.keys()].filter((k) => !a.has(k))).toEqual([]);
    const badPlaceholders = [...a].filter(([k, v]) => placeholders(v).join() !== placeholders(b.get(k)!).join()).map(([k]) => k);
    expect(badPlaceholders).toEqual([]);
    const empty = [...b].filter(([, v]) => !v.trim()).map(([k]) => k);
    expect(empty).toEqual([]);
  });
  if (lng === 'zh-CN' || lng === 'zh-TW') {
    it('keeps the Chinese tagline', () => {
      const bundle = JSON.parse(readFileSync(file, 'utf8')) as { app: { tagline: string } };
      expect(bundle.app.tagline).toBe(lng === 'zh-CN' ? '查看，更能编辑PDF' : '查看，更能編輯PDF');
    });
  }
  if (lng === 'zh-TW') {
    it('is generated from zh-CN with Taiwan wording and no Simplified leftovers', () => {
      // globalSetup generated it; a second run must find it current.
      expect(execFileSync(process.execPath, ['scripts/generate-zh-tw.mjs'], { encoding: 'utf8' })).toContain('up to date');
      const text = readFileSync(file, 'utf8');
      expect(text).toContain('數位簽章');
      expect(text).toContain('開啟');
      expect(text).not.toMatch(/[“”]/);
      // Phrase overrides apply in one pass: 撤銷→復原 (undo) must not rewrite other rules' output.
      expect(text).toContain('憑證廢止清單');
      expect(text).not.toContain('復原清單');
      // A few characters that only exist in Simplified Chinese.
      expect(text).not.toMatch(/[们这个说开关页档编辑签证书删]/);
    });
  }
});
