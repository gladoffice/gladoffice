// SPDX-License-Identifier: Apache-2.0
// The guide follows the build's feature switches, as the MCP server does (docs/spec/scene3d.md,
// Feature switch). Vitest runs with the defaults: 3D off, SVG on.
import { describe, expect, it } from 'vitest'
import { guideCommand } from '../src/commands/guide'
import { run } from './helpers'
import { injectLibrary, LIBRARY_CHAIR } from './scene-helpers'

describe('guide and the feature switches', () => {
  it('shows the updated paragraph index in the Docs columns recipe', async () => {
    const guide = await run(['guide', 'docs', 'setPageSetup'])
    expect(guide.stdout).toContain(
      'The break becomes block 1 and moves the original paragraph to block 2.',
    )
    expect(guide.stdout).toContain('confirm column counts 1, 2, 1')
  })

  it('shows the compact index and the installed design capabilities', async () => {
    expect((await run(['guide'])).stdout).toContain('call `guide` with `index: true`')
    const index = await run(['guide', 'pdf', '--index'])
    expect(index.stdout).toContain('pdf_pages_rotate {')
    expect(index.stdout).not.toContain('Examples:')
    const design = await run(['guide', 'design', 'fonts'])
    expect(design.code).toBe(0)
    expect(design.stdout).toMatch(/locally renderable/i)
  })

  it('shows how to create and export a website', async () => {
    expect((await run(['guide', 'design', 'pages'])).stdout).toContain(
      'convert site.glad --to html --html-format single --out site.html',
    )
    expect((await run(['guide', 'design', 'arrange'])).stdout).toContain(
      'A fixed artboard scales as a whole on small screens.',
    )
  })

  it('says the cut-out and OCR run here, upscale and colorize in a connected Image tab', async () => {
    const guide = (await run(['guide', 'image', 'picture'])).stdout
    expect(guide).toContain('`removeBackground` and `blurBackground` run the cut-out model here')
    expect(guide).toContain('`recognizeText` (OCR) runs here too')
    expect(guide).toContain('`upscale` and `colorize` run in the app')
  })

  it('shows how to break Sheets sort ties with thenBy', async () => {
    const guide = await run(['guide', 'sheets', 'sortRange'])
    expect(guide.stdout).toContain('"thenBy":[{"column":"C","order":"desc"}]')
    expect(guide.stdout).toContain('Exact ties keep their original order.')
  })

  it('the CLI guide hides 3d while the 3D switch is off', async () => {
    expect(guideCommand.usage).not.toMatch(/\|3d\|/)
    // `guide` alone lists every domain of this build (agent-editors.md, Guide completeness)
    const none = await run(['guide'])
    expect(none.code).toBe(0)
    expect(none.stdout).not.toMatch(/\b3d\b/)
    expect(none.stdout).toContain('svg')
    const unknown = await run(['guide', 'nope'])
    expect(unknown.code).not.toBe(0)
    expect(unknown.stderr).not.toMatch(/\b3d\b/)
    expect(unknown.stderr).toContain('svg')
    const refused = await run(['guide', '3d'])
    expect(refused.code).not.toBe(0)
    const all = await run(['guide', '--fingerprint', '--json'])
    expect(Object.keys(all.json().detail.fingerprints)).not.toContain('3d')
    expect(Object.keys(all.json().detail.fingerprints)).toContain('svg')
  }, 120_000)

  it('model3d search lists library ids while the 3D switch is off', async () => {
    await injectLibrary()
    const found = await run(['model3d', 'search', 'chair', '--json'])
    expect(found.code, found.stdout).toBe(0)
    expect(found.json().detail.results.map((r: { id: string }) => r.id)).toContain(LIBRARY_CHAIR)
    expect(found.json().summary).toContain('"src":"model:<id>"')
    expect(found.json().summary).not.toContain('"kind":"model"')
    const read = await run(['model3d', 'read', 'x.glb'])
    expect(read.code).not.toBe(0)
    expect(read.stderr).toContain('model3d search')
  }, 120_000)
})
