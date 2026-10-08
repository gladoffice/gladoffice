#!/usr/bin/env node
/**
 * Generates the Traditional Chinese (Taiwan) UI strings from the Simplified
 * Chinese ones: OpenCC (cn → twp, i.e. Taiwan standard with phrase
 * conversion), then `src/locales/overrides/zh-TW.json`:
 *   - "phrases": replacements applied to the converted text, for terms
 *     OpenCC leaves in mainland usage (e.g. 數字證書 → 數位憑證);
 *   - "keys": whole strings by dotted key, for the rare case a phrase rule
 *     cannot express.
 * The output `src/locales/zh-TW.json` is generated (not committed); it is
 * refreshed on install, when Vite starts or builds, and before unit tests.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';

const root = new URL('../', import.meta.url);
export const ZH_CN = fileURLToPath(new URL('src/locales/zh-CN.json', root));
export const OVERRIDES = fileURLToPath(new URL('src/locales/overrides/zh-TW.json', root));
export const ZH_TW = fileURLToPath(new URL('src/locales/zh-TW.json', root));

function convertTree(node, convert, phrases, keys, path = []) {
  if (typeof node === 'string') {
    const key = path.join('.');
    if (Object.hasOwn(keys, key)) return keys[key];
    // One pass, longest phrase first at each position: a replacement is never matched again.
    return phrases ? convert(node).replace(phrases.pattern, (m) => phrases.map.get(m)) : convert(node);
  }
  if (Array.isArray(node)) return node.map((v, i) => convertTree(v, convert, phrases, keys, [...path, String(i)]));
  if (node && typeof node === 'object') {
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, convertTree(v, convert, phrases, keys, [...path, k])]));
  }
  return node;
}

function loadOverrides() {
  const overrides = existsSync(OVERRIDES) ? JSON.parse(readFileSync(OVERRIDES, 'utf8')) : {};
  // Longest phrases first so a longer rule wins over a rule for its substring.
  const entries = Object.entries(overrides.phrases ?? {}).sort((a, b) => b[0].length - a[0].length);
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const phrases = entries.length ? { pattern: new RegExp(entries.map(([from]) => escape(from)).join('|'), 'gu'), map: new Map(entries) } : null;
  return { phrases, keys: overrides.keys ?? {} };
}

/**
 * Convert a whole JSON tree of Simplified Chinese strings the same way as the app UI
 * (the website reuses this). `keys` overrides apply only to the app's own strings.
 */
export function convertTreeToZhTw(tree, { withKeyOverrides = false } = {}) {
  const { phrases, keys } = loadOverrides();
  return convertTree(tree, OpenCC.Converter({ from: 'cn', to: 'twp' }), phrases, withKeyOverrides ? keys : {});
}

/** Writes zh-TW.json when its content changed; returns true when it wrote. */
export function generateZhTw() {
  const source = JSON.parse(readFileSync(ZH_CN, 'utf8'));
  const text = JSON.stringify(convertTreeToZhTw(source, { withKeyOverrides: true }), null, 2) + '\n';
  if (existsSync(ZH_TW) && readFileSync(ZH_TW, 'utf8') === text) return false;
  writeFileSync(ZH_TW, text);
  return true;
}

/** Vite plugin: generate before dev/build and regenerate when the sources change. */
export function zhTwPlugin() {
  return {
    name: 'gladoffice-pdf-zh-tw',
    buildStart() {
      generateZhTw();
      this.addWatchFile(ZH_CN);
      if (existsSync(OVERRIDES)) this.addWatchFile(OVERRIDES);
    },
    configureServer(server) {
      server.watcher.add([ZH_CN, OVERRIDES]);
      server.watcher.on('change', (file) => {
        if (file === ZH_CN || file === OVERRIDES) generateZhTw();
      });
    },
  };
}

/** Vitest globalSetup entry. */
export default function setup() {
  generateZhTw();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(generateZhTw() ? `wrote ${ZH_TW}` : `${ZH_TW} is up to date`);
}
