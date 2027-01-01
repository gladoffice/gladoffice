// SPDX-License-Identifier: Apache-2.0
// The conversion table stays the registry's and the editors' (docs/spec/conversions.md, 10.1):
// `bun run gen:conversions` writes it again after a change to either.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { conversions } from '@gladoffice/platform/conversions'
import { kindRegistry, type KindEntry } from '../src/shell-registry'
import { en } from '../src/i18n/en'

const registry = kindRegistry as Record<string, KindEntry>

describe('the conversion table', () => {
  it('the conversion table matches the shell registry', () => {
    expect(conversions.map((entry) => entry.kind)).toEqual(Object.keys(registry))
    for (const entry of conversions) {
      expect(entry.opens, entry.kind).toEqual(registry[entry.kind]!.extensions)
      expect(entry.feature, entry.kind).toBe(registry[entry.kind]!.feature)
    }
  })

  it("the conversion table matches every editor's Save As and Export lists", async () => {
    const checkedIn = readFileSync(
      new URL('../../../packages/platform/src/conversions.json', import.meta.url),
      'utf8',
    )
    // imported by a computed path, so the web typecheck does not walk every editor it reads
    const generator = fileURLToPath(new URL('../../../tools/gen-conversions.ts', import.meta.url))
    const { conversionsJson } = (await import(/* @vite-ignore */ generator)) as {
      conversionsJson(): Promise<string>
    }
    // run `bun run gen:conversions` when this fails
    expect(checkedIn).toBe(await conversionsJson())
    // it imports every editor's format module: slow on a loaded machine
  }, 180_000)

  it("the option start values are the editors' own, so Batch convert loads no editor for them", () => {
    // generated from the Image editor's QUALITY_START and Audio's BITRATES (the test above
    // keeps them equal); only the targets whose Save As asks for them carry them
    const withSettings = conversions.flatMap(({ kind, targets }) =>
      targets.flatMap((target) =>
        target.settings ? [[kind, target.ext, target.settings] as const] : [],
      ),
    )
    expect(withSettings.map(([kind, ext]) => `${kind}:${ext}`)).toEqual([
      ...['image:jpg', 'image:webp', 'image:avif', 'svg:jpg', 'svg:webp', 'svg:avif'],
      ...['audio:mp3', 'audio:ogg'],
    ])
    const audio = conversions.find((entry) => entry.kind === 'audio')!.targets
    expect(audio.find((target) => target.ext === 'mp3')!.settings!.bitrate!.start).toBe(192)
    // the page itself imports no editor module for them
    const page = readFileSync(
      new URL('../src/components/ConvertPage.svelte', import.meta.url),
      'utf8',
    )
    expect(page).not.toMatch(/@gladoffice\/(audio|image-editor)/)
  })

  it("only the PDF editor's Combine files is still a dialog-only target", () => {
    // every other dialog export has a headless entry (conversions.md 10.7)
    const dialogOnly = conversions.flatMap(({ kind, targets }) =>
      targets.filter((target) => target.via === 'ui').map((target) => `${kind}:${target.id}`),
    )
    expect(dialogOnly).toEqual(['pdf:pdf'])
  })

  it.each([
    ['astro', 'Astro Project (.zip)'],
    ['hugo', 'Hugo Project (.zip)'],
  ] as const)(
    'the conversion table offers %s as a ZIP for websites and apps only',
    (own, label) => {
      const found = conversions.flatMap(({ kind, targets }) =>
        targets.filter(({ id }) => id === own).map((target) => ({ kind, ...target })),
      )
      expect(found).toEqual([
        {
          kind: 'design',
          id: own,
          ext: own,
          file: 'zip',
          via: 'export',
          docKind: ['site', 'app'],
        },
      ])
      expect(en[`saveFormat_${own}`]).toBe(label)
    },
  )

  it('every dialog export names its option group', () => {
    const groups = conversions.flatMap(({ kind, targets }) =>
      targets.flatMap((target) =>
        target.options ? [`${kind}:${target.id}:${target.options}`] : [],
      ),
    )
    expect(groups.sort()).toEqual(
      [
        'docs:epub:epub',
        'docs:pdf:pdf',
        'code:epub:epub',
        ...['slides', 'design'].flatMap((kind) => [
          `${kind}:jpeg:images`,
          `${kind}:mp4:video`,
          `${kind}:webm:video`,
          `${kind}:gif:gif`,
          // the Animated GIF's APNG and WebP take its options
          `${kind}:apng:gif`,
          `${kind}:webp:gif`,
        ]),
        'pdf:jpeg:images',
        'svg:mp4:video',
        'svg:webm:video',
        'svg:gif:gif',
        'svg:apng:gif',
        'svg:animated-webp:gif',
      ].sort(),
    )
    // a video export needs the browser's encoder, probed when the batch runs
    for (const { targets } of conversions)
      for (const target of targets)
        if (target.options === 'video') expect(target.needs, target.id).toBe('video-encoder')
  })

  it('every target extension has a Save as type label', () => {
    const missing = conversions.flatMap(({ kind, targets }) =>
      targets
        .filter(({ id }) => !(`saveFormat_${kind}_${id}` in en) && !(`saveFormat_${id}` in en))
        .map(({ id }) => `${kind}:${id}`),
    )
    expect(missing).toEqual([])
  })
})
