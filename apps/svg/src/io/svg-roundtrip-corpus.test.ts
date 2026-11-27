// SPDX-License-Identifier: Apache-2.0
/**
 * The saved file is stable (docs/spec/svg-editor.md, Git-friendly layout): every sample,
 * every animated library asset and every fixture saves, opens to an equal project from its
 * own model, and saves the same bytes again.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { GLADOFFICE_SVG_NAMESPACE, readSvgFile, serializeSvgFile } from './svg-file'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const read = (dir: string) =>
  readdirSync(join(ROOT, dir))
    .filter((name) => name.endsWith('.svg'))
    .map((name) => ({ name, text: readFileSync(join(ROOT, dir, name), 'utf8') }))

const animated = (svg: string) => /@keyframes|<animate|<set[\s>]/.test(svg)
const BUNDLES = join(ROOT, 'apps/svg/library/bundles')
const library = existsSync(BUNDLES)
  ? readdirSync(BUNDLES)
      .filter((name) => name.endsWith('.json'))
      .flatMap((bundle) =>
        Object.entries(
          (JSON.parse(readFileSync(join(BUNDLES, bundle), 'utf8')) as { assets: Record<string, string> })
            .assets,
        ).map(([name, text]) => ({ name, text })),
      )
      // all with SVG_CORPUS_ALL=1 (2,000+ files, minutes): run it after a writer change
      .filter((file) => process.env.SVG_CORPUS_ALL === '1' || animated(file.text))
  : []
const samples = read('apps/svg/samples/files')
const files = [...samples, ...library, ...read('apps/svg/src/io/__fixtures__')]

describe('sample metadata', () => {
  it.each(samples.map((file) => [file.name, file.text] as const))(
    '%s has the metadata JSON that the writer produces',
    (name, text) => {
      const metadata = (svg: string) =>
        new DOMParser()
          .parseFromString(svg, 'image/svg+xml')
          .getElementsByTagNameNS(GLADOFFICE_SVG_NAMESPACE, 'svg')[0]!
      const element = metadata(text)
      const opened = readSvgFile(text, name)
      const written = metadata(serializeSvgFile(opened.project))
      expect(opened.fromMetadata, name).toBe(true)
      expect(opened.markupDiffers, name).toBe(false)
      expect(element.isEqualNode(written), name).toBe(true)
    },
  )
})

describe('every sample, animated library asset and fixture', () => {
  it('there are files to check', () => {
    expect(files.length).toBeGreaterThan(40)
  })

  it.each(files.map((file) => [file.name, file.text] as const))(
    '%s saves, opens to an equal project and saves the same bytes again',
    (name, text) => {
      const saved = serializeSvgFile(readSvgFile(text, name).project)
      const reopened = readSvgFile(saved, name)
      expect(reopened.fromMetadata, name).toBe(true)
      expect(reopened.markupDiffers, name).toBe(false)
      const again = serializeSvgFile(reopened.project)
      expect(again === saved, name).toBe(true)
      expect(readSvgFile(again, name).project).toEqual(reopened.project)
      expect(saved).not.toMatch(/[ \t]\n|\r/)
      expect(saved.endsWith('</svg>\n')).toBe(true)
    },
  )
})
