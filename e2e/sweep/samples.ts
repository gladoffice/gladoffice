// SPDX-License-Identifier: Apache-2.0
// What the UI sweep opens in each kind (docs/testing/ui-sweep.md, What it does): a small
// sample file from the repository, or a new document where a new link fits better.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { kindBuild, kindRegistry } from '../../apps/web/src/shell-registry'
import { gladBytes } from '../web/glad-file'
import { dropFile, editor, feature3d, featureSvg, repoRoot, type Kind } from '../web/helpers'

type Sample =
  { file: string; mime: string } | { link: string } | { bytes: () => Buffer; name: string }

const matrix = (name: string) => `e2e/fixtures/conversion-matrix/${name}`

/** every kind's sample: the conversion-matrix fixtures where there is one */
const samples: Record<Kind, Sample> = {
  docs: {
    file: matrix('matrix.docx'),
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  sheets: {
    file: matrix('matrix.xlsx'),
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  slides: {
    file: 'fixtures/generated/chart-deck.pptx',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  pdf: { file: matrix('matrix.pdf'), mime: 'application/pdf' },
  // the design's JSON source, zipped as a .glad (docs/spec/editors/design.md, The .glad file)
  design: {
    name: 'matrix.glad',
    bytes: () =>
      gladBytes(JSON.parse(readFileSync(join(repoRoot, matrix('matrix.glad.json')), 'utf8'))),
  },
  code: { file: matrix('matrix.md'), mime: 'text/markdown' },
  music: {
    file: 'fixtures/music/morning-light.gladmusic',
    mime: 'application/vnd.gladoffice.music+json',
  },
  image: { file: matrix('viewers/photo.png'), mime: 'image/png' },
  // an .svg file opens in Code & Text first; the SVG editor's own document is a new one
  svg: { link: 'svg' },
  audio: { file: matrix('viewers/tone.wav'), mime: 'audio/wav' },
  subtitles: { file: matrix('matrix.srt'), mime: 'application/x-subrip' },
  ebook: { file: matrix('matrix.epub'), mime: 'application/epub+zip' },
  archive: { file: matrix('matrix.tar'), mime: 'application/x-tar' },
  font: { file: matrix('viewers/matrix.otf'), mime: 'font/otf' },
  email: { file: matrix('viewers/mail.eml'), mime: 'message/rfc822' },
  calendar: { file: matrix('matrix.ics'), mime: 'text/calendar' },
  notebook: { file: matrix('matrix.ipynb'), mime: 'application/x-ipynb+json' },
  video: { file: matrix('viewers/clip.webm'), mime: 'video/webm' },
  model: { file: matrix('viewers/cube.glb'), mime: 'model/gltf-binary' },
  paged: { file: 'packages/djvu/tests/fixtures/bundle.djvu', mime: 'image/vnd.djvu' },
  cad: { file: matrix('matrix.dxf'), mime: 'image/vnd.dxf' },
  scene3d: { link: '3d' },
  // bytes nothing else opens (apps/web/src/unknown-file.ts)
  hex: { name: 'mystery.xyz', bytes: () => Buffer.from([0, 1, 2, 0xfe, 0xff, 0x80, 0x10, 0]) },
}

/** the kinds this build has (feature switches as in e2e/web/helpers.ts) */
export function sweptKinds(only = process.env.GLADOFFICE_SWEEP_KINDS): Kind[] {
  const wanted = only
    ?.split(',')
    .map((kind) => kind.trim())
    .filter(Boolean)
  return (Object.keys(kindRegistry) as Kind[]).filter((kind) => {
    if (wanted?.length && !wanted.includes(kind)) return false
    const feature = (kindRegistry[kind] as { feature?: string }).feature
    if (feature === '3d' && !feature3d) return false
    if (feature === 'svg' && !featureSvg) return false
    return true
  })
}

/** whether the kind's editor is an iframe island rather than a Svelte page editor */
export const isIsland = (kind: Kind) => kindBuild[kind].mount !== 'page'

/** opens the kind's sample in a fresh page and waits for its editor */
export async function openSample(page: Page, kind: Kind): Promise<void> {
  const sample = samples[kind]
  if ('link' in sample) {
    await page.goto(`/#/new/${sample.link}`)
  } else {
    await page.goto('/')
    if ('bytes' in sample) await dropFile(page, sample.name, sample.bytes(), '')
    else {
      const bytes = readFileSync(join(repoRoot, sample.file))
      await dropFile(page, sample.file.split('/').pop()!, bytes, sample.mime)
    }
  }
  await editor(page, kind)
}
