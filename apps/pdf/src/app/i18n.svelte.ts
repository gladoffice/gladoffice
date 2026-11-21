// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor's interface strings (docs/spec/i18n.md): one flat dictionary per
 * GladOffice language (src/locales/<lang>.ts). English ships with the editor; any other
 * language is fetched before the switch, so the UI never shows mixed languages. The
 * current language is a `$state` rune: every label read through `t` follows a switch.
 */
import { format, platformShortcuts, type Lang, type Params } from '@gladoffice/i18n';
import { en } from '@/locales/en';

type Leaf = keyof typeof en;
type Strings = Record<Leaf, string>;
type Plural = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
type PluralBase<K> = K extends `${infer B}_${Plural}` ? B : never;
/** a dictionary key, or a plural's name without its `_<category>` */
export type Key = Leaf | PluralBase<Leaf>;

const loaders = import.meta.glob<{ default: Strings }>(['../locales/*.ts', '!../locales/en.ts']);
const tables: Partial<Record<Lang, Strings>> = { en };
let current = $state.raw<Lang>('en');
let languageRequest = 0;

/** The strings of `lng`, fetched once; throws when the fetch fails. */
async function stringsFor(lng: Lang): Promise<Strings> {
  const table = tables[lng];
  if (table) return table;
  const loader = loaders[`../locales/${lng}.ts`];
  if (!loader) throw new Error(`No PDF dictionary for ${lng}`);
  return (tables[lng] = (await loader()).default);
}

/**
 * Switch the UI language live. A failed fetch throws and keeps the current language.
 * Resolves false when a later request superseded this one while its strings loaded.
 */
export async function changeLanguage(lng: Lang): Promise<boolean> {
  const request = ++languageRequest;
  await stringsFor(lng);
  if (request !== languageRequest) return false;
  current = lng;
  return true;
}

export function initI18n(lng: Lang = 'en'): Promise<void> {
  return lng === 'en' ? Promise.resolve() : changeLanguage(lng).then(() => {});
}

/** The current language's dictionary (command search names its commands in English by key). */
export function currentStrings(): Strings {
  return tables[current] ?? en;
}

/** The current UI language (reactive). */
export function lang(): Lang {
  return current;
}

/** `key` in `table`: for a numeric count, `_zero` at 0, then the plural category, then the key. */
function lookup(table: Strings, lng: Lang, key: string, count: unknown): string | undefined {
  const strings = table as Record<string, string>;
  if (typeof count == 'number') {
    const found =
      (count === 0 ? strings[`${key}_zero`] : undefined) ??
      strings[`${key}_${new Intl.PluralRules(lng).select(count)}`];
    if (found !== undefined) return found;
  }
  return strings[key];
}

/**
 * The string for `key` in the current language, its shortcuts in the system's form and its
 * `{placeholders}` filled from `params`; English where the language lacks it.
 */
export function t(key: Key | (string & {}), params?: Record<string, unknown>): string {
  const lng = current;
  const count = params?.count;
  const own = lookup(tables[lng] ?? en, lng, key, count);
  const text = own ?? lookup(en, 'en', key, count) ?? key;
  // a parameter is shown as its text; tests/app/i18n-keys.test.ts checks the literal keys
  return format(platformShortcuts(text, own === undefined ? 'en' : lng), params as Params, lng);
}
