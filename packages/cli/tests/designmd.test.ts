// SPDX-License-Identifier: Apache-2.0
// A project's DESIGN.md as a theme for outside agents (docs/spec/stylepick.md 8.1).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { TOOLS } from '../src/mcp/tools'
import { readGladFile, run, tempDir } from './helpers'

/** a deck that shows its brand's name on its slides */
const TEMPLATE = 'presentation-surma-safer-waters-g34039'

const MD = [
  '# Acme — design system',
  '```css',
  ':root {',
  '  --color-bg: #FFFFFF; --color-text: #10203A; --color-primary: #E4572E;',
  "  --color-secondary: #17BEBB; --font-heading: 'Sora', sans-serif; --font-body: 'Inter', sans-serif;",
  '  --radius-md: 12px; --text-h1: 40px; --text-body: 16px;',
  '}',
  '```',
].join('\n')

const ops = (dir: string, list: unknown[]) => {
  const file = join(dir, 'ops.json')
  writeFileSync(file, JSON.stringify(list))
  return file
}

async function themeXml(path: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(path))
  const name = Object.keys(zip.files).find((n) => /theme\/theme\d*\.xml$/.test(n))!
  return zip.file(name)!.async('string')
}

it('importDesignMd applies a theme to a design and a document', async () => {
  const dir = tempDir()
  // a design: its colour, fonts and corners recorded with their values
  const glad = join(dir, 'poster.glad')
  expect(
    (await run(['design', 'create', '--blank', '1080x1080', '--out', glad, '--json'])).code,
  ).toBe(0)
  const applied = await run([
    'design',
    'apply',
    glad,
    '--ops',
    ops(dir, [{ op: 'importDesignMd', markdown: MD }]),
    '--json',
  ])
  expect(applied.code, applied.stdout).toBe(0)
  const design = (await readGladFile(glad)).design
  expect(design.items.colour).toMatch(/^designmd:/)
  expect(design.imported.colour.values.light.primary).toBe('#E4572E')
  expect(design.imported.fonts.values.heading.family).toBe('Sora')
  // a file without colour tokens is a rejected op that writes nothing
  const before = readFileSync(glad, 'utf8')
  const refused = await run([
    'design',
    'apply',
    glad,
    '--ops',
    ops(dir, [{ op: 'importDesignMd', markdown: '# Notes' }]),
    '--json',
  ])
  expect(refused.code).not.toBe(0)
  expect(refused.stdout + refused.stderr).toMatch(/no colour tokens/)
  expect(readFileSync(glad, 'utf8')).toBe(before)

  // a document: theme colours and fonts, heading and body sizes
  const md = join(dir, 'doc.md')
  writeFileSync(md, '# Title\n\nBody text.\n')
  const docx = join(dir, 'doc.docx')
  expect(
    (await run(['create', '--type', 'docx', '--from', md, '--out', docx, '--json'])).code,
  ).toBe(0)
  const docs = await run([
    'docs',
    'apply',
    docx,
    '--ops',
    ops(dir, [{ op: 'importDesignMd', markdown: MD }]),
    '--json',
  ])
  expect(docs.code, docs.stdout).toBe(0)
  const theme = await themeXml(docx)
  expect(theme).toContain('E4572E')
  expect(theme).toMatch(/<a:majorFont>\s*<a:latin typeface="Sora"/)
  const zip = await JSZip.loadAsync(readFileSync(docx))
  const styles = await zip.file('word/styles.xml')!.async('string')
  expect(styles).toMatch(/w:styleId="Heading1"[\s\S]*?<w:sz w:val="60"\/>/)
}, 240_000)

it('create --design-md starts in the theme', async () => {
  const dir = tempDir()
  const designMd = join(dir, 'DESIGN.md')
  writeFileSync(designMd, MD)
  const glad = join(dir, 'start.glad')
  const made = await run([
    'design',
    'create',
    '--blank',
    '1920x1080',
    '--kind',
    'deck',
    '--design-md',
    designMd,
    '--out',
    glad,
    '--json',
  ])
  expect(made.code, made.stdout).toBe(0)
  expect((await readGladFile(glad)).design.items.colour).toMatch(/^designmd:/)

  const deck = join(dir, 'deck.pptx')
  const slides = await run([
    'create',
    '--type',
    'pptx',
    '--ops',
    ops(dir, [{ op: 'addBlankSlide', target: { slide: 0 } }]),
    '--design-md',
    designMd,
    '--out',
    deck,
    '--json',
  ])
  expect(slides.code, slides.stdout).toBe(0)
  const deckTheme = await themeXml(deck)
  expect(deckTheme).toContain('E4572E')
  expect(deckTheme).toContain('Sora')

  const md = join(dir, 'doc.md')
  writeFileSync(md, '# Title\n')
  const docx = join(dir, 'doc.docx')
  const doc = await run([
    'create',
    '--type',
    'docx',
    '--from',
    md,
    '--design-md',
    designMd,
    '--out',
    docx,
    '--json',
  ])
  expect(doc.code, doc.stdout).toBe(0)
  expect(await themeXml(docx)).toContain('E4572E')

  // the MCP tools take the file's text
  for (const name of ['design_create', 'create_docx', 'create_pptx'])
    expect(
      TOOLS.find((t) => t.name === name)?.options?.some(
        (o) => typeof o === 'object' && o.key === 'design_md',
      ),
      name,
    ).toBe(true)
}, 240_000)

it.each(['docs', 'design'])('the %s guide creates a themed file from DESIGN.md', async (domain) => {
  const cwd = tempDir()
  writeFileSync(join(cwd, 'DESIGN.md'), MD)
  writeFileSync(join(cwd, 'doc.md'), '# Title')
  const guide = await run(['guide', domain])
  const example = guide.stdout.match(/`([^`]+--design-md [^`]+)`/)![1]!
  const made = await run(example.split(' '), { cwd })
  expect(made.code, made.stderr).toBe(0)
  if (domain === 'docs') expect(await themeXml(join(cwd, 'doc.docx'))).toContain('E4572E')
  else
    expect((await readGladFile(join(cwd, 'start.glad'))).design.items.colour).toMatch(/^designmd:/)
})

it('applyBrand gives a template the logo, its colours and the fonts', async () => {
  const dir = tempDir()
  // a 2 × 1 PNG in #c81e28
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGM4IacBRAAIqQIdPFZnmwAAAABJRU5ErkJggg=='
  writeFileSync(join(dir, 'logo.png'), Buffer.from(png, 'base64'))
  const glad = join(dir, 'deck.glad')
  const made = await run(['design', 'create', '--template', TEMPLATE, '--out', glad, '--json'], {
    cwd: dir,
  })
  expect(made.code, made.stdout).toBe(0)
  const op = { op: 'applyBrand', src: 'logo.png', name: 'Acme', headingFont: 'Sora' }
  const applied = await run(['design', 'apply', glad, '--ops', ops(dir, [op]), '--json'], {
    cwd: dir,
  })
  expect(applied.code, applied.stdout).toBe(0)
  const doc = await readGladFile(glad)
  expect(doc.design.items.colour).toMatch(/^brand:/)
  expect(doc.design.imported.colour.values.light.primary.toLowerCase()).toBe('#c81e28')
  expect(doc.design.imported.fonts.values.heading.family).toBe('Sora')
  expect(JSON.stringify(doc.pages)).toContain('"role":"logo"')
  // a file that is no picture is a refused op
  const refused = await run(
    [
      'design',
      'apply',
      glad,
      '--ops',
      ops(dir, [{ ...op, src: 'https://a.test/x.png' }]),
      '--json',
    ],
    { cwd: dir },
  )
  expect(refused.code).not.toBe(0)
})
