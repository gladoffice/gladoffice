// SPDX-License-Identifier: Apache-2.0
import { createRequire } from 'node:module'
import type { Plugin } from 'vite'

const NAMES = ['all', 'letters', 'punctuations'] as const
// The module keeps cjk-regex's path, so the license notices still credit the package.
const ID = `\0${createRequire(import.meta.url).resolve('cjk-regex')}?precomputed`

/**
 * Univer's text renderer builds three CJK character classes with cjk-regex, which
 * bundles every Unicode property table (about 500 KB) to compute them. The classes
 * are fixed, so the build computes them once and ships only their sources: the same
 * `toString(flags)` and `toRegExp(flags)` results, without the tables.
 */
export async function cjkRegexModule(): Promise<string> {
  const cjk = await import('cjk-regex')
  const sources = Object.fromEntries(
    NAMES.map((name) => [
      name,
      { plain: cjk[name]().toString(), unicode: cjk[name]().toString('u') },
    ]),
  )
  return `// SPDX-License-Identifier: Apache-2.0
// cjk-regex 3 (MIT) character classes, computed at build time by apps/web/config/cjk-regex.ts.
const SOURCES = ${JSON.stringify(sources)};
const charset = (name) => ({
  toString: (flags = '') => SOURCES[name][flags.includes('u') ? 'unicode' : 'plain'],
  toRegExp(flags) {
    return new RegExp(this.toString(flags), flags);
  },
});
${NAMES.map((name) => `export const ${name} = () => charset(${JSON.stringify(name)});`).join('\n')}
`
}

/** Resolves `cjk-regex` to its precomputed classes in the production build. */
export function precomputedCjkRegex(): Plugin {
  return {
    name: 'gladoffice-precomputed-cjk-regex',
    apply: 'build',
    enforce: 'pre',
    resolveId: (source) => (source === 'cjk-regex' ? ID : null),
    load: (id) => (id === ID ? cjkRegexModule() : null),
  }
}
