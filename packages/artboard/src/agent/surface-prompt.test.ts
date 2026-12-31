// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { SAVE_THROUGH_WORKSPACE } from '@gladoffice/platform/agent-surface'
import type { TemplateLibrary } from '../components/config'
import { editor } from '../store/editorStore.svelte'
import type { DocKind } from '../types'
import { createDocument } from '../utils/factory'
import { DESIGN_GUIDE, REVIEW_SHEET } from './design-guide'
import { DESIGN_RULES, DIRECTIONS } from './design-rules'
import { createArtboardAgentSurface } from './surface'
import { artboardTools } from './tools'

const library: TemplateLibrary = {
  index: [],
  loadCategory: async () => [],
  load: async () => {
    throw new Error('Prompt inspection must not load a template')
  },
}

const variants = (['design', 'deck', 'site', 'app'] satisfies DocKind[]).flatMap((kind) =>
  [false, true].map((templates) => ({ kind, templates })),
)

describe.each(variants)('$kind prompt (templates: $templates)', ({ kind, templates }) => {
  async function prompt() {
    const doc = createDocument({ name: 'Brief', width: 1080, height: 1080 })
    doc.kind = kind
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface({
      ...(templates ? { templates: library } : {}),
    })
    try {
      const reply = await agent.inspect({})
      if (!reply.ok) throw new Error(reply.message)
      return reply.value.manifest.systemPrompt
    } finally {
      agent.dispose()
    }
  }

  it('the editor prompt sends saving and exporting to the workspace tools', async () => {
    const text = await prompt()
    expect(text).toContain(SAVE_THROUGH_WORKSPACE)
    expect(text).not.toContain('Never save, export')
  })

  it('the prompt carries the shared design rules for a new design', async () => {
    expect(await prompt()).toContain(DESIGN_RULES)
  })

  it('the prompt offers three directions before a long design', async () => {
    expect(await prompt()).toContain(DIRECTIONS)
    // asked once, with the brief's question, and only when the request is open
    expect(DIRECTIONS).toMatch(/request is open/)
    expect(DIRECTIONS).toMatch(/three short directions in the same message/)
    expect(DIRECTIONS).toMatch(/scripted run.*choose one yourself.*and build/)
    expect(DIRECTIONS.length).toBeLessThan(1000)
  })

  it('the prompt carries the full design guide after the rules', async () => {
    // owner decision, 2026-11-08: the guide is the default, not read on demand
    expect(await prompt()).toContain(`## Full design guide\n\n${DESIGN_GUIDE}`)
    expect(DESIGN_RULES.split('\n')[0]).toMatch(/follow the full design guide/)
    expect(DESIGN_RULES.length).toBeLessThan(3000)
  })

  it('the rules and the guide carry the language rule', () => {
    // owner decisions, 2026-11-09: the subject's country never switches the language (round 27)
    const rule =
      "Write the piece's text in the language the user names, else that of the copy they gave, else that of their request, even for a subject abroad; never switch language on your own."
    expect(DESIGN_RULES).toContain(rule)
    expect(DESIGN_GUIDE).toContain(rule)
  })

  it("the guide's section 11 is the review sheet and the rules point to it", () => {
    // owner decisions, 2026-11-09: one review text for every channel
    expect(DESIGN_GUIDE.trimEnd().endsWith(REVIEW_SHEET.trimEnd())).toBe(true)
    expect(REVIEW_SHEET).toMatch(/^### 11\. /)
    for (const part of [
      'contact sheet',
      'not in the brief',
      'Review:',
      'empty picture frame',
      'through text',
    ])
      expect(REVIEW_SHEET).toContain(part)
    expect(DESIGN_RULES).toMatch(/section 11/)
    expect(DESIGN_RULES).toMatch(/Review line/)
  })

  it('the review sheet asks for defects first and small fixes', () => {
    // owner decision, 2026-11-09, after blind round 23: big redesigns brought new collisions
    expect(REVIEW_SHEET).toMatch(/Defects first/)
    expect(REVIEW_SHEET).toMatch(/at most one small/)
    expect(REVIEW_SHEET).toMatch(/[Nn]ever rebuild a page's layout or add new objects/)
    expect(REVIEW_SHEET).toMatch(/timeline, chart, diagram or rule near text/)
    expect(REVIEW_SHEET.indexOf('Defects first')).toBeLessThan(REVIEW_SHEET.indexOf('Design'))
  })

  it('the review sheet asks for real charts', () => {
    // owner decision, 2026-11-09, after blind round 27: a meaningless progress bar for "11.3 t"
    // and stranded labels over a stacked bar, where the best arms drew a waffle chart and a grid
    const design = REVIEW_SHEET.slice(
      REVIEW_SHEET.indexOf('3. **Design**'),
      REVIEW_SHEET.indexOf('4. **Score'),
    )
    expect(design).toMatch(/charts \(three or more related numbers/)
    expect(design).toMatch(/true proportions, labels on it and the key value highlighted/)
    expect(design).toMatch(/no bar, progress bar or gauge whose length means nothing/)
    expect(design).toMatch(/one big number may stand alone/)
    // the P2 guide (2026-11-09) draws the user's numbers in the deck rule instead of pointing here
    expect(DESIGN_GUIDE).toMatch(
      /The user's numbers are drawn large as the slide's picture, in true proportion/,
    )
  })

  it('a removal tidies the space it leaves', () => {
    // owner decision, 2026-11-09, after blind round 24: deleted facts left empty boxes
    expect(REVIEW_SHEET).toMatch(/tidy its space with small moves/)
    expect(REVIEW_SHEET).toMatch(/shrink or remove the emptied card, row or box/)
    expect(REVIEW_SHEET).toMatch(/enlarge the facts left/)
    expect(REVIEW_SHEET).toMatch(/no box with only a heading/)
  })

  it('no empty picture frames: without a real picture the page is carried by type, colour or pattern', () => {
    // owner decision, 2026-11-09 (blind round 27): every one of our decks left an empty photo
    // frame and both reviewers punished it as unfinished
    expect(DESIGN_GUIDE).toContain('never leave an empty or placeholder picture frame')
    expect(DESIGN_GUIDE).toMatch(
      /type at poster scale, full colour fields, or a pattern or texture/,
    )
    expect(REVIEW_SHEET).toContain('An empty or placeholder picture frame is a defect')
    expect(DESIGN_RULES).toContain('Never leave an empty picture frame')
    expect(DESIGN_RULES).not.toContain('use a real picture or leave an empty picture frame')
    // a named real thing: the user's picture or nothing (the P2 guide, 2026-11-09, has no frame for it)
    expect(DESIGN_GUIDE).toContain("use the user's picture or leave it out and tell the user")
    expect(DESIGN_GUIDE).not.toContain('leave an empty picture frame the user fills')
  })

  it("the subject's object is drawn, never a token of basic shapes", () => {
    // owner decision, 2026-11-09, blind rounds r34/r35: the P2 guide (draw the subject's object,
    // a second mass beside every slide title, the numbers drawn large) beat the guide that banned
    // pictures built from shapes, whose decks fell back to big type and a pattern
    expect(DESIGN_GUIDE).toContain("**Draw the subject's object.**")
    expect(DESIGN_GUIDE).toContain('Never a token made of a few basic shapes')
    expect(DESIGN_GUIDE).not.toContain('No pictures built from shapes')
    expect(DESIGN_GUIDE).toContain('Beside its title every slide carries a second mass')
    expect(DESIGN_RULES).toContain(
      "Draw the subject's main object as a real line illustration, never a token of a few basic shapes",
    )
    expect(DESIGN_RULES).toContain('every slide has a second mass beside its title')
    expect(DESIGN_RULES).not.toContain('out of basic shapes')
  })

  it('a review fixes a crossing by moving or scaling, never by deleting the drawing', () => {
    // owner decision, 2026-11-09 (design bench r34/r35, REVIEW_KEEP_ART)
    expect(REVIEW_SHEET).toContain('never by deleting the drawing')
    expect(REVIEW_SHEET).toMatch(
      /enlarge the main visual or the facts left so the area is used again/,
    )
  })

  it('the design guide sends image prompts to the user in the answer, never onto the page', () => {
    // owner decision, 2026-11-09: blind tests kept finding image prompts printed in frames
    expect(DESIGN_GUIDE).toContain(
      'Image prompts go to the user in your answer, never on the page.',
    )
    expect(DESIGN_GUIDE).not.toContain('label the frame with the prompt')
  })

  it('the creation prompt asks once for only the missing five-element brief', async () => {
    const text = await prompt()
    expect(text).toContain('Before creating a design, page or deck')
    expect(text).toContain('use the conversation as a brief')
    expect(text).toContain(
      'If essentials are missing, ask ONE short message about only the missing parts',
    )
    expect(text).toContain('audience; task/purpose; sections/modules; real content, data and names')
    expect(text).toContain('constraints (size/format, style/colours, exclusions)')
    expect(text).toContain('Wait for the answer before generating')
  })

  it('the creation prompt proceeds on a specific request or just do it with concrete content', async () => {
    const text = await prompt()
    expect(text).toContain(
      'If the request is already specific or the user says "just do it", proceed without questions',
    )
    expect(text).toContain('Fill gaps with sensible, specific choices')
    expect(text).toContain("write natural, real-sounding content in the user's language")
    expect(text).toContain('Never use generic filler, lorem ipsum or "Your title here"')
    expect(text).toContain('or other placeholder text')
    expect(text).toContain('never add unrequested sections/modules')
    expect(text).toContain('Keep all content editable')
  })

  it('the edit prompt limits changes to the request and uses design items across the document', async () => {
    const text = await prompt()
    expect(text).toContain(
      'change only what was requested, one thing at a time; preserve everything else',
    )
    expect(text).toContain(
      'For document-wide colours/fonts/lines/shapes use restyle_design {items} with only the requested item, not per-element edits',
    )
    expect(text).toContain(
      'Recreate the whole document only when the user says the overall direction is wrong',
    )
    expect(text).toContain('write_design replaces every page')
    if (templates) {
      expect(text).toContain('never switch templates for a local edit')
      // docs/spec/ai.md, Sample text is never the result
      expect(text).toContain('on an empty document it brings sample text, so write_content follows')
      expect(text).toContain('One template per request')
      expect(text).toContain('Both tools replace all pages; use design_apply for local edits')
      expect(text).not.toContain('To change the look, apply another template')
    }
  })

  // docs/spec/agent-editors.md, Design and Slides: the real-model review of 2026-11-05
  it('the prompt cites pages by their name, bounds checks and flags invented facts', async () => {
    const text = await prompt()
    expect(text).toContain(kind === 'deck' ? '[slide 3](pagenav://3)' : '[page 3](pagenav://3)')
    expect(text).not.toContain(kind === 'deck' ? '[page 3]' : '[slide 3]')
    expect(text).toContain(
      'once the design is written, at most 6 render or design_check rounds a request',
    )
    expect(text).toContain('numbers, names, dates or quotes the user did not give')
    if (kind === 'deck') expect(text).toMatch(/body text 28.40 px/)
    if (templates) expect(text).toContain('say which sections or texts it left out')
    if (templates)
      expect(text).toContain(
        'A one-page website (a landing page with several sections) is one page, so describe it with write_design',
      )
  })

  // real-model evaluation, 2026-11-13: a new page in the site's style that nothing linked to
  it('the site prompt links a new page from the navigation', async () => {
    const text = await prompt()
    const line = 'A new page of a website or app is reached from its navigation'
    if (kind === 'site' || kind === 'app') {
      expect(text).toContain(line)
      expect(text).toMatch(/footer nav.*same batch/)
    } else expect(text).not.toContain(line)
    if (kind === 'site') expect(text).toContain('with role "section" and a kind')
  })
})

it('the generation tools preserve the requested scope instead of suggesting extra modules', () => {
  const { common, templates } = artboardTools()
  const description = (name: string) =>
    [...common, ...templates].find((entry) => entry.tool.name === name)!.tool.description
  for (const name of ['write_design', 'write_content']) {
    expect(description(name)).toContain('never for local edits')
  }
  expect(description('write_content')).toContain('only the requested sections/modules')
  expect(description('write_content')).not.toContain('home, services, pricing, contact')
  expect(description('write_content')).not.toContain(
    'title slide, sections, content, stats, team, closing',
  )
  expect(description('restyle_design')).toContain(
    'items for document-wide colours/fonts/lines/shapes, one requested item at a time',
  )
})
