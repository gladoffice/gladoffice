// SPDX-License-Identifier: Apache-2.0
// `gladoffice guide style <style-id>` (docs/spec/agent-editors.md, Design items and the AI):
// a visual style's brief, for prompts.
// The prompts name each style's fonts from packages/fonts/hosted/<family>/faces.json, which git
// does not hold: in a fresh worktree run `bun run assets:fetch` first (AGENTS.md, Commands), or
// every test here fails with ENOENT on a faces.json.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { neverSentencesPath, promptPath } from '@gladoffice/stylepick/prompt'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import { briefPath } from '@gladoffice/stylepick/picker/brief'
import { VIDEO_MOTION_NEUTRAL } from '@gladoffice/artboard/agent/video-motion-guide'
import { stylesAvailable } from '../src/resources'
import { run, tempDir } from './helpers'

function setup() {
  const dir = tempDir()
  const data = join(dir, 'stylepick')
  for (const [lang, text] of [
    ['en', 'Plain, carved copy. Avoid gradients.'],
    ['fr', 'Un texte simple et taillé.'],
  ]) {
    const path = join(data, briefPath('woodcut', lang!))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify({ woodcut: text }))
  }
  // as the bundle holds it: the never sentences outside the prompt bucket, English only
  const { never, ...woodcut } = promptData('woodcut', 'en')
  for (const [path, content] of [
    [promptPath('woodcut', 'en'), { woodcut }],
    [neverSentencesPath('woodcut', 'en'), { woodcut: never }],
  ] as const) {
    mkdirSync(dirname(join(data, path)), { recursive: true })
    writeFileSync(join(data, path), JSON.stringify(content))
  }
  const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_STYLEPICK_DATA: data }
  return { dir, env }
}

describe('gladoffice guide style', () => {
  it('guide style prints an AI prompt from the local data', async () => {
    const { dir, env } = setup()
    const result = await run(['guide', 'style', 'woodcut', '--prompt', '--kind', 'poster'], {
      cwd: dir,
      env,
    })
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('# Linocut and woodcut')
    expect(result.stdout).toContain('## Palette')
    expect(result.stdout).not.toContain('{subject}')
    const invalid = await run(
      ['guide', 'style', 'woodcut', '--prompt', '--kind', 'app', '--json'],
      { cwd: dir, env },
    )
    expect(invalid.code).not.toBe(0)
    expect(invalid.json().message).toContain(
      'deck, poster, site, doc, social, card, designmd, video',
    )
  })

  it('guide style --kind video prints the video prompt', async () => {
    const { dir, env } = setup()
    const result = await run(['guide', 'style', 'woodcut', '--prompt', '--kind', 'video'], {
      cwd: dir,
      env,
    })
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('Make a video in the Linocut and woodcut style.')
    expect(result.stdout).toContain('## Motion')
    expect(result.stdout).toContain('## Video')
    expect(result.stdout).toContain('30 fps')
    // it ends with the latest motion guide (owner decision, 2026-11-18)
    expect(result.stdout.trimEnd().endsWith(VIDEO_MOTION_NEUTRAL.trim())).toBe(true)
    expect(result.stdout).toContain('## Video motion guide\n')
  })

  it('guide style --kind designmd prints the style as a DESIGN.md', async () => {
    const { dir, env } = setup()
    const result = await run(['guide', 'style', 'woodcut', '--prompt', '--kind', 'designmd'], {
      cwd: dir,
      env,
    })
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('# Linocut and woodcut — design system')
    expect(result.stdout).toContain('```css')
    expect(result.stdout).toContain('--color-on-primary')
    expect(result.stdout).toContain('## Never')
    expect(result.stdout).toContain('https://font0.gladoffice.com/')
  })

  it('design create with a style carries the style prompt without a design guide', async () => {
    const { dir, env } = setup()
    const out = join(dir, 'deck.glad')
    const made = await run(
      [
        'design',
        'create',
        '--blank',
        '1920x1080',
        '--kind',
        'deck',
        '--style',
        'woodcut',
        '--out',
        out,
        '--json',
      ],
      { cwd: dir, env },
    )
    expect(made.code).toBe(0)
    const detail = made.json().detail
    expect(detail.style).toBe('woodcut')
    expect(detail.stylePrompt).toContain('# Linocut and woodcut')
    // the design guide is the agent's to read once (guide design design), not each style's
    expect(detail.stylePrompt).not.toMatch(/## (How to work|Craft|For a slide deck)/)
    // an unknown id fails before anything is written
    const missing = await run(
      [
        'design',
        'create',
        '--blank',
        '800x600',
        '--style',
        'woodcutt',
        '--out',
        join(dir, 'x.glad'),
        '--json',
      ],
      { cwd: dir, env },
    )
    expect(missing.code).not.toBe(0)
    expect(missing.json().detail.closest).toContain('woodcut')
    expect(existsSync(join(dir, 'x.glad'))).toBe(false)
  })

  it("guide style prints a style's brief", async () => {
    const { dir, env } = setup()
    const en = await run(['guide', 'style', 'woodcut'], { cwd: dir, env })
    expect(en.code).toBe(0)
    expect(en.stdout).toContain('The visual style "woodcut"')
    expect(en.stdout).toContain('Plain, carved copy. Avoid gradients.')
    const fr = await run(['guide', 'style', 'woodcut', '--lang', 'fr'], { cwd: dir, env })
    expect(fr.stdout).toContain('Un texte simple et taillé.')
    // a language without its own briefs: English, answered in the user's language
    const de = await run(['guide', 'style', 'woodcut', '--lang', 'de', '--json'], {
      cwd: dir,
      env,
    })
    const { detail } = de.json()
    expect(detail.style).toBe('woodcut')
    expect(detail.brief).toBe(
      "Plain, carved copy. Avoid gradients.\n\nAnswer in the user's language.",
    )
  })

  it('a language without bundled prompts reads the English one; no data names no internal folder', async () => {
    const { dir, env } = setup()
    const de = await run(['guide', 'style', 'woodcut', '--prompt', '--lang', 'de'], {
      cwd: dir,
      env,
    })
    expect(de.code, de.stderr).toBe(0)
    // the style's own words in English, the prompt's frame in German
    expect(de.stdout).toContain('# Linocut and woodcut')
    // features.libraries.styles reads the same answer
    expect(stylesAvailable(env)).toBe(true)
    const empty = tempDir()
    const none = await run(['guide', 'style', 'woodcut', '--prompt', '--json'], {
      cwd: dir,
      env: { ...env, GLADOFFICE_STYLEPICK_DATA: empty },
    })
    // the style data is a library: unavailable, exit 4 (docs/spec/agent-editors.md)
    expect(none.code).toBe(4)
    expect(none.json()).toMatchObject({ code: 'unavailable', detail: { needs: 'library:styles' } })
    const text = JSON.stringify(none.json())
    expect(text).toContain('in this installation')
    expect(text).not.toMatch(/stylepick|STYLEPICK|checkout|web build|packages\//)
  })

  it('a non-English prompt reads the English never sentences when only those are bundled', async () => {
    const { dir, env } = setup()
    const never = promptData('woodcut', 'en').never as string[]
    expect(never.length).toBeGreaterThan(0)
    const de = await run(
      ['guide', 'style', 'woodcut', '--prompt', '--kind', 'designmd', '--lang', 'de'],
      {
        cwd: dir,
        env,
      },
    )
    expect(de.code, de.stderr).toBe(0)
    for (const sentence of never) expect(de.stdout).toContain(sentence)
  })

  it('guide style refuses a style without a brief', async () => {
    const { dir, env } = setup()
    const missing = await run(['guide', 'style', 'swiss', '--json'], { cwd: dir, env })
    expect(missing.code).not.toBe(0)
    expect(missing.json().message).toMatch(/no style "swiss"/)
    // a misspelt id gets the closest ones the data knows
    const typo = await run(['guide', 'style', 'woodcat', '--json'], { cwd: dir, env })
    expect(typo.code).toBe(1)
    expect(typo.json().detail.closest[0]).toBe('woodcut')
    expect(typo.json().message).not.toMatch(/web build/)
    const none = await run(['guide', 'style', '--json'], { cwd: dir, env })
    expect(none.code).not.toBe(0)
    expect(none.json().message).toMatch(/needs a style id/)
  })
})
