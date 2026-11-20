// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/export/bundles.ts [--out <dir>] [<style-id>…] — every style (or the named ones) as
 * a folder another project or an AI can take whole (docs/spec/stylepick.md 8.2, Style
 * bundles): DESIGN.md, tokens.css, tokens.json and links.json, plus index.json, written to
 * dist-style-bundles/ at the repository root. Deterministic; no network. Uses only the data
 * subpaths: no artboard module is loaded.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { DATA } from '../../src/core/data'
import { stylePrompt, type PromptExample } from '../../src/prompt'
import { fontFolderUrl } from '../../src/prompt/style-prompt'
import { designTokens, tokensCss, tokensJson } from '../../src/tokens'
import { ROOT, readJson } from '../lib/data'
import { promptData } from '../prompts/data'

/** the production addresses a bundle links to (styles-site.md, Build and hosting) */
export interface BundleSites {
  /** the main site, which serves the style site under `styles/` */
  site: string
  /** the picture sites, in order: `img<N>-…` pictures live on the N-th */
  pictures: readonly string[]
}
const SITES: BundleSites = {
  site: 'https://gladoffice.com/',
  pictures: [
    'https://img0.gladoffice.com/',
    'https://img1.gladoffice.com/',
    'https://img2.gladoffice.com/',
  ],
}
const DEFAULT_OUT = join(ROOT, '..', '..', 'dist-style-bundles')
export const BUNDLE_FILES = ['DESIGN.md', 'tokens.css', 'tokens.json', 'links.json'] as const
export type BundleFile = (typeof BUNDLE_FILES)[number]

/** the showcase themes a style page shows, in its order */
const THEMES = ['still', 'scene', 'person']

/** each style's showcase pictures (`stimuli/manifest.json`), in the style page's order */
let pictureNames: Map<string, { theme: string; name: string }[]> | undefined
function picturesOf(id: string) {
  if (!pictureNames) {
    pictureNames = new Map()
    for (const s of readJson<{ id: string; style: string; theme: string }[]>(
      'stimuli/manifest.json',
    )) {
      if (!THEMES.includes(s.theme)) continue
      const list = pictureNames.get(s.style) ?? []
      list.push({ theme: s.theme, name: `${s.id}.webp` })
      pictureNames.set(s.style, list)
    }
    for (const list of pictureNames.values())
      list.sort((a, b) => THEMES.indexOf(a.theme) - THEMES.indexOf(b.theme))
  }
  return pictureNames.get(id) ?? []
}

/** a picture on the site its name says, as the style site links it */
function pictureAt(sites: readonly string[], name: string, thumb = false): string {
  const match = /^img([1-9]\d*)-/.exec(name)
  const host = sites[match ? Number(match[1]) : 0] ?? sites[0]!
  return `${host}${thumb ? 'thumb/' : ''}${name}`
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** One style's bundle: each file's text. */
export async function styleBundle(
  id: string,
  sites: BundleSites = SITES,
): Promise<Record<BundleFile, string>> {
  const data = promptData(id, 'en')
  const tokens = designTokens(data)
  const pictures = picturesOf(id).map((p) => ({
    theme: p.theme,
    url: pictureAt(sites.pictures, p.name),
    thumb: pictureAt(sites.pictures, p.name, true),
  }))
  const links = {
    id,
    name: data.name,
    page: `${sites.site}styles/${id}`,
    pictures,
    fonts: (data.fonts.faces ?? []).map((f) => ({
      family: f.family,
      roles: f.roles,
      css: `${fontFolderUrl(f.slug)}font.css`,
    })),
  }
  const examples: PromptExample[] = pictures.map((p) => ({ kind: 'picture', url: p.url }))
  const designMd = await stylePrompt({ [id]: data }, id, {
    lang: 'en',
    purpose: 'user',
    kind: 'designmd',
    examples,
  })
  return {
    'DESIGN.md': designMd,
    'tokens.css': tokensCss(tokens),
    'tokens.json': json(tokensJson(tokens)),
    'links.json': json(links),
  }
}

/** Writes the named styles (all by default) and the index; returns the folders written. */
export async function writeBundles(
  out = DEFAULT_OUT,
  ids: readonly string[] = DATA.styles.map((s) => s.id),
  sites: BundleSites = SITES,
): Promise<string[]> {
  const known = new Set(DATA.styles.map((s) => s.id))
  const unknown = ids.filter((id) => !known.has(id))
  if (unknown.length) throw new Error(`unknown style: ${unknown.join(', ')}`)
  const index: { id: string; name: string }[] = []
  const dirs: string[] = []
  for (const id of ids) {
    const files = await styleBundle(id, sites)
    const dir = join(out, id)
    mkdirSync(dir, { recursive: true })
    for (const name of BUNDLE_FILES) writeFileSync(join(dir, name), files[name])
    index.push({ id, name: (JSON.parse(files['links.json']) as { name: string }).name })
    dirs.push(dir)
  }
  writeFileSync(join(out, 'index.json'), json(index))
  return dirs
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    options: { out: { type: 'string' } },
    allowPositionals: true,
  })
  const dirs = await writeBundles(
    values.out ?? DEFAULT_OUT,
    positionals.length ? positionals : undefined,
  )
  console.log(`${dirs.length} style bundles in ${values.out ?? DEFAULT_OUT}`)
}
