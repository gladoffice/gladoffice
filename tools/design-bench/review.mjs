// SPDX-License-Identifier: Apache-2.0
// node review.mjs <round> <RUN...>: the app's design review (docs/spec/ai.md, Design review and
// Review before finishing; packages/ai-web/src/agent-review.ts) applied to benchmark decks.
// For each draft <round>/runs/<RUN>/ (deck.html, raw-answer.txt when there is one), up to 2 rounds:
//  1. measure: render the deck, check.mjs's findings (errors and warnings) and factCheck from
//     packages/artboard/src/agent/design-review.ts against the brief; badness = errors +
//     notInBrief + 2 × missing, as reviewMeasures.
//  2. vision proxy: deepseek-flash, with the run's system prompt, sees one numbered contact sheet
//     and close views (1280 wide) of the slides with findings, then of those with lines near text
//     (at most 8), findings boxed and numbered, and writes the app's critique: defects first, then
//     at most one small move a slide; a removed fact's space is tidied with small moves.
//  3. fix: deepseek-v4-pro continues the draft's conversation (system: SYSTEM plus the arm's text,
//     plus REVIEW_SHEET when the arm has no section 11 of its own; user: the brief; assistant: the draft) with the
//     app's round message, asking for the Review line and the complete fixed HTML deck.
//  4. keep the better (keepFixes): the fixed deck is measured again and the lower total badness
//     wins; only on equal badness deepseek-flash sees the two contact sheets as A and B in random
//     order and picks one, and without a pick the earlier version stays. The next round
//     starts from the kept version; a round's answer without a complete deck ends the review.
// Output: <round>/runs/<OUT>/ with deck.html (the kept version), round-N/ (message, critique,
// pictures, raw answer, reasoning, measures, comparison) and meta.json. OUT is REVIEW_ARM plus the
// draft's slot (REVIEW_ARM=NEWREV: OURS1 → NEWREV1; default: the draft's arm plus "R").
// The key stays in ds.mjs: never print, log or copy it.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { chat, MODEL } from './ds.mjs'
import { ROOT, SYSTEM, armOf, armText, readBrief, roundDir, runId } from './arms.mjs'
import { measureDeck, productNameOf, W, H } from './check.mjs'

const { factCheck, keepFixes, reviewMeasures } = await import(
  join(ROOT, 'packages/artboard/src/agent/design-review.ts')
)
const { REVIEW_SHEET } = await import(join(ROOT, 'packages/artboard/src/agent/design-guide.ts'))

const [round, ...drafts] = process.argv.slice(2)
if (!round || !drafts.length) throw new Error('usage: review.mjs <round> <RUN...>')
const VISION = 'deepseek-flash'
const MAX_ROUNDS = 2,
  MAX_FINDINGS = 8000,
  MAX_BRIEF = 4000,
  MAX_VIEWS = 8,
  MAX_TOKENS = Number(process.env.MAX_TOKENS) || 393216
const MIN_SLIDES = +(process.env.MIN_SLIDES || 6)
const brief = readBrief()

// The vision prompts of agent-review.ts (critique, comparison) and critiqueDefects, word for word.
// KEEP_ART (rounds r34 and later; the app's review since 2026-11-09, packages/ai-web/src/agent-review.ts)
// is in the critique and the round message: a crossing is fixed by moving or scaling, never by
// deleting the drawing, and an emptied area is used again. REVIEW_KEEP_ART=0 leaves it out, to
// reproduce rounds before r34.
const KEEP_ART =
  process.env.REVIEW_KEEP_ART !== '0'
    ? ' A line, drawing or shape crossing text is fixed by moving or scaling it or the text, never by deleting the drawing; when a fix empties an area, enlarge the main visual or the facts left to use it again.'
    : ''
const DEFECT_KINDS =
  'text crossed or touched by a line, rule, dot or shape or by other text, text clipped or off the page, leftovers and notes to the maker, placeholders and empty picture frames, unreadable text, a chart whose lengths do not match its numbers'
const critiquePrompt = (previous) =>
  [
    'You are the eyes of a designer who cannot see pictures. The pictures show their design as drawn: first one contact sheet of every page, numbered from 1, for fill and variety; then close views of pages with findings or with lines near text, findings boxed and numbered.',
    `The user's words: ${brief.slice(0, MAX_BRIEF) || '(none)'}`,
    `Review what you see as section 11 of the design guide says, in two parts. First a line "Defects:" and the concrete defects, page by page: ${DEFECT_KINDS}, facts not in the user's words or missing${previous ? ", and cards, rows or boxes the previous review's fixes emptied: the last picture is the contact sheet from before those fixes, and a card, row or box that held content there and is now empty or holds only a heading is a defect" : ''}. ${previous ? 'Any other' : 'A'} card, row or box with only a label or heading, or otherwise hollow, is a suggestion, not a defect. Quote the text you mean and give each one small fix.${KEEP_ART} For a removed fact, tidy the space it leaves: shrink or remove the emptied card, row or box, let the rest share the space, enlarge the facts left. Type sizes, line breaks, spacing, colour and emphasis are not defects unless the text cannot be read. Write "Defects: none" alone on its line when there is none. Then a line "Suggestions:" and, only for a page without defects, at most one small design move. Never rebuild a page's layout or add new objects. Do not praise and do not invent a problem you cannot see. At most 12 short lines.`,
  ].join('\n\n')
const comparisonPrompt = (defects) =>
  [
    'Two versions of the same design, each drawn as one contact sheet of every page: the first picture is A, the second is B.',
    `The user's words: ${brief.slice(0, MAX_BRIEF) || '(none)'}`,
    ...(defects
      ? [
          `A reviewer named these defects in one of the versions; a version that still shows them is worse:\n${defects}`,
        ]
      : []),
    'Which is the better design for them: pages that use their frame, a clear main element, nothing clipped or crossing text, no leftovers, the facts the user gave? Answer with one letter, A or B.',
  ].join('\n\n')
/** The defects part of a critique; '' when it names none (agent-review.ts critiqueDefects). */
function critiqueDefects(critique) {
  const lines = critique.trim().split('\n')
  const bare = (line) => line.replace(/^[\s*_#>-]+/, '')
  const head = /^defects\b[^:\n]{0,30}:[\s*_]*/i
  const start = lines.findIndex((line) => head.test(bare(line)))
  const end = lines.findIndex((line, i) => i > start && /^suggestions?\b/i.test(bare(line)))
  const part = (
    start < 0
      ? critique
      : [
          bare(lines[start]).replace(head, ''),
          ...lines.slice(start + 1, end < 0 ? undefined : end),
        ].join('\n')
  ).trim()
  // "none", or one line opening with "none" and saying why ("none. I checked all six pages")
  return /^[\s*_.-]*(?:none|no defects?)(?:[\s*_.]*$|[.;:,]\s[^\n]*$)/i.test(part) ? '' : part
}

const extract = (text) => {
  let html = text
  const m = html.match(/```(?:html)?\s*\n([\s\S]*?)```/)
  if (m) html = m[1]
  const s = html.search(/<!doctype html|<html/i)
  return s < 0 ? '' : html.slice(s)
}
const countSlides = (html) => (html.match(/<section[^>]*class="[^"]*\bslide\b/gi) || []).length
const reviewLine = (text) =>
  (text.match(/^[\s*_`#>]*Review:.*$/m)?.[0] ?? '')
    .replace(/^[\s*_`#>]+/, '')
    .replace(/[*_`]+$/, '')
    .trim() || null
const jpeg = (buf) => ({
  type: 'image_url',
  image_url: { url: `data:image/jpeg;base64,${buf.toString('base64')}` },
})

/* global document -- page.evaluate callbacks run in the browser */
const browser = await chromium.launch()

/** One page that draws PNGs into a JPEG: the numbered contact sheet, or one slide with its findings boxed. */
async function draw(htmlBody, width, height) {
  const page = await browser.newPage({ viewport: { width, height } })
  try {
    await page.setContent(
      `<style>html,body{margin:0;background:#777;font:600 22px sans-serif}</style>${htmlBody}`,
    )
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())))
    return await page.screenshot({ type: 'jpeg', quality: 80, fullPage: true })
  } finally {
    await page.close()
  }
}
const src = (png) => `data:image/png;base64,${png.toString('base64')}`
const sheetOf = (slides) =>
  draw(
    `<div style="display:grid;grid-template-columns:repeat(3,480px);gap:10px;padding:10px">${slides
      .map(
        (s, i) =>
          `<div style="position:relative"><img src="${src(s)}" style="width:480px;height:270px;display:block"><b style="position:absolute;left:0;top:0;background:#000;color:#fff;padding:2px 8px">${i + 1}</b></div>`,
      )
      .join('')}</div>`,
    1510,
    300,
  )
// close views at 1280×720: slides with findings, then slides with lines near text (as design_check
// views), issues boxed (red errors, orange warnings) and numbered
const OVERLAY = 1280 / W
const overlayOf = (png, issues) =>
  draw(
    `<div style="position:relative;width:1280px;height:${Math.round(H * OVERLAY)}px"><img src="${src(png)}" style="width:100%;height:100%;display:block">${issues
      .filter((i) => i.box)
      .map(({ n, severity, box: [x, y, w, h] }) => {
        const c = severity === 'error' ? '#e00' : '#f80'
        const s = (v) => Math.round(v * OVERLAY)
        return `<div style="position:absolute;left:${s(x) - 2}px;top:${s(y) - 2}px;width:${s(w) + 4}px;height:${s(h) + 4}px;outline:3px solid ${c}"><b style="position:absolute;left:-3px;top:-28px;background:${c};color:#fff;padding:0 6px">${n}</b></div>`
      })
      .join('')}</div>`,
    1280,
    Math.round(H * OVERLAY),
  )

/** design_check on HTML: findings, facts, measures, the sheet and the overlays. */
async function check(file) {
  const { texts, findings, slides, lined } = await measureDeck(browser, file, {
    productName: productNameOf(brief),
  })
  const issues = findings.map((f, i) => ({ n: i + 1, ...f }))
  const counts = { error: 0, warn: 0 }
  for (const i of issues) counts[i.severity]++
  const facts = factCheck(texts, brief)
  const measures = reviewMeasures({ errors: counts.error, facts })
  const sheet = await sheetOf(slides)
  const pages = [...new Set([...issues.filter((i) => i.box).map((i) => i.page), ...lined])]
    .sort((a, b) => a - b)
    .sort((a, b) => +!issues.some((i) => i.page === a) - +!issues.some((i) => i.page === b))
    .slice(0, MAX_VIEWS)
  const overlays = []
  for (const p of pages)
    overlays.push(
      await overlayOf(
        slides[p],
        issues.filter((i) => i.page === p),
      ),
    )
  const output = {
    slides: slides.length,
    counts,
    // pages 1-based in the text for the model, as the pictures are numbered
    issues: issues.map(({ page, box: _box, ...i }) => ({ ...i, page: page + 1 })),
    sheet: 'the first picture: every page, numbered from 1',
    ...(pages.length
      ? {
          views: `pictures 2-${pages.length + 1}: pages ${pages.map((p) => p + 1).join(', ')} (numbered from 1), issues boxed and numbered`,
        }
      : {}),
    facts: { ...facts, notInBrief: facts.notInBrief.map((f) => ({ ...f, page: f.page + 1 })) },
    measures,
  }
  const clean = !counts.error && !counts.warn && !measures.notInBrief && !measures.missing
  return { output: JSON.stringify(output), measures, sheet, overlays, clean, issues }
}

const usage = {}
function addUsage(model, u) {
  if (!u) return
  const t = (usage[model] ??= { calls: 0, prompt: 0, completion: 0, reasoning: 0, cacheHit: 0 })
  t.calls++
  t.prompt += u.prompt_tokens ?? 0
  t.completion += u.completion_tokens ?? 0
  t.reasoning += u.completion_tokens_details?.reasoning_tokens ?? 0
  t.cacheHit += u.prompt_cache_hit_tokens ?? 0
}

/** One request to the vision model with the run's system prompt; tried twice; '' when it fails. */
async function look(system, text, images, dir, tag) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const t0 = Date.now()
    try {
      const r = await chat({
        model: VISION,
        max_tokens: 8192,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: [{ type: 'text', text }, ...images.map(jpeg)] },
        ],
      })
      addUsage(VISION, r.usage)
      writeFileSync(join(dir, `${tag}.txt`), r.content)
      if (r.reasoning) writeFileSync(join(dir, `${tag}-reasoning.txt`), r.reasoning)
      const info = {
        attempt,
        wallSeconds: (Date.now() - t0) / 1000,
        finish: r.finish,
        usage: r.usage,
      }
      if (r.content.trim()) return { text: r.content.trim(), ...info }
    } catch (e) {
      writeFileSync(join(dir, `${tag}-error.txt`), String(e.message).slice(0, 500))
    }
  }
  return { text: '' }
}

for (const draft of drafts) {
  const arm = armOf(draft)
  const draftDir = join(roundDir(round), 'runs', draft)
  const outRun = runId(
    process.env.REVIEW_ARM || `${arm}R`,
    draft.slice(arm.length).replace(/^_/, ''),
  )
  const out = join(roundDir(round), 'runs', outRun)
  if (existsSync(join(out, 'meta.json'))) throw new Error(`${out} is done; remove it to run again`)
  mkdirSync(out, { recursive: true })
  const started = Date.now()
  const guide = await armText(arm)
  // the review sheet is in the system prompt, as in the app; an arm without it gets it appended,
  // and an arm with its own version of section 11 (P2) keeps that one
  const ownSheet = guide.includes(REVIEW_SHEET) || /^### 11\. Review, then fix$/m.test(guide)
  const system = [SYSTEM, guide, ownSheet ? '' : REVIEW_SHEET]
    .filter(Boolean)
    .join('\n\n')
  const draftHtml = readFileSync(join(draftDir, 'deck.html'), 'utf8')
  const rawFile = join(draftDir, 'raw-answer.txt')
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: brief },
    { role: 'assistant', content: existsSync(rawFile) ? readFileSync(rawFile, 'utf8') : draftHtml },
  ]
  const meta = {
    run: outRun,
    draft,
    arm,
    guide:
      arm === 'OURS'
        ? 'the current DESIGN_GUIDE (the draft was made with an earlier one)'
        : `arms ${arm}`,
    reviewSheetAppended: !ownSheet,
    systemBytes: Buffer.byteLength(system),
    fixModel: MODEL,
    visionModel: VISION,
    rounds: [],
  }
  /** The version the deck is now: its file and its check. */
  let current = { file: join(out, 'deck-0.html'), from: 'draft' }
  writeFileSync(current.file, draftHtml)
  current.check = await check(current.file)
  meta.draft = current.check.measures
  let pending = null
  /** The version before the last kept fixes. */
  let keptFrom = null
  for (let n = 1; ; n++) {
    const dir = join(out, `round-${n}`)
    // ---- keep the better: judge the previous round's fixes ----
    let settled = ''
    if (pending) {
      const before = pending.version,
        after = current
      const b = before.check.measures,
        a = after.check.measures
      // the lower total badness wins; only a tie goes to the blind comparison, and only when
      // the round named a defect (keepFixes)
      const tie = a.badness === b.badness
      const afterFirst = Math.random() >= 0.5
      const cmp =
        tie && pending.named
          ? await look(
              system,
              comparisonPrompt(pending.defects),
              afterFirst
                ? [after.check.sheet, before.check.sheet]
                : [before.check.sheet, after.check.sheet],
              pending.dir,
              'compare',
            )
          : null
      const letter = cmp && /\b([AB])\b/.exec(cmp.text.split('\n').at(-1) ?? '')?.[1]
      const prefer = letter ? ((letter === 'A') !== afterFirst ? 'before' : 'after') : undefined
      const keep = keepFixes(b, a, prefer)
      const why = `badness ${b.badness} before, ${a.badness} after${prefer ? `; the vision model preferred the version ${prefer} them` : ''}`
      settled = keep
        ? `Round ${pending.round}'s fixes were kept (${why}).`
        : `Round ${pending.round}'s fixes ${tie ? 'were no better' : 'made it worse'} (${why}), so the app restored the version before them.`
      Object.assign(pending.record, {
        compare: cmp
          ? {
              order: afterFirst ? 'B=before, A=after' : 'A=before, B=after',
              answer: cmp.text,
              prefer: prefer ?? null,
              usage: cmp.usage,
            }
          : tie
            ? 'not asked: the round named no defect'
            : 'not asked: the badness differs',
        after: a,
        kept: keep ? 'after' : 'before',
        why: settled,
      })
      keptFrom = keep ? before : null
      // a whole-deck answer cannot be undone in place: say which version the next fix starts from
      if (!keep) {
        current = before
        settled += ' The deck is again the version before those fixes; fix that version.'
      }
    }
    if (n > MAX_ROUNDS) break
    mkdirSync(dir, { recursive: true })
    // ---- the round: the check, the critique, the message ----
    const c = current.check
    writeFileSync(join(dir, 'check.json'), JSON.stringify(JSON.parse(c.output), null, 2))
    writeFileSync(join(dir, 'sheet.jpg'), c.sheet)
    c.overlays.forEach((o, i) => writeFileSync(join(dir, `overlay-${i + 1}.jpg`), o))
    // after kept fixes the critique also sees the sheet from before them (boxes they emptied)
    const previous = keptFrom?.check.sheet
    const seen = await look(
      system,
      critiquePrompt(!!previous),
      [c.sheet, ...c.overlays, ...(previous ? [previous] : [])],
      dir,
      'critique',
    )
    const record = {
      round: n,
      from: current.from,
      before: c.measures,
      pictures: 1 + c.overlays.length,
      critique: seen.text ? { usage: seen.usage, wallSeconds: seen.wallSeconds } : null,
    }
    meta.rounds.push(record)
    // a page measured clean is left alone unless the critique names a concrete defect
    const zero = c.measures.badness === 0
    const defects = seen.text ? critiqueDefects(seen.text) : ''
    record.defectsNamed = !!defects
    if (c.clean && !seen.text) {
      record.skipped = 'the check found nothing and there is no critique'
      break
    }
    if (zero && seen.text && !defects) {
      record.skipped =
        'design_check measured badness 0 and the second reviewer named no defect, so the result was left as it is'
      break
    }
    const findings = c.output.slice(0, MAX_FINDINGS)
    const text = [
      `Round ${n} of ${MAX_ROUNDS}. The app checked the result against the user's words.`,
      ...(settled ? [settled] : []),
      `design_check: ${findings}`,
      ...(seen.text
        ? [
            `A second reviewer that can see looked at the pages for you; it can be wrong, so check each point against the findings and your document:\n${zero ? defects : seen.text}`,
          ]
        : []),
      zero
        ? `The check measured no defects (badness 0). Fix only the defects ${seen.text ? 'the second reviewer names' : 'the findings name'} that are concrete: ${DEFECT_KINDS}. Make no design moves and do not rearrange a page: a clean page stays as it is.${KEEP_ART} Start your answer with the one Review line, then the complete fixed HTML file, fixing only those defects. When there is none, write the Review line and say the work is done, without the HTML.`
        : `Review the result as section 11 of the design guide says (the review sheet): defects first, then at most one small move on a page without defects. Start your answer with the one Review line, then the complete fixed HTML file, fixing only what the review names; do not restyle what works, never rebuild a page's layout or add new objects.${KEEP_ART} When you remove a fact, tidy the space it leaves with small moves: shrink or remove the emptied card, row or box, let the rest share the space, enlarge the facts left; never leave an empty card or row or a box with only a heading. When nothing needs fixing, write the Review line and say the work is done, without the HTML.`,
    ].join('\n\n')
    writeFileSync(join(dir, 'message.txt'), text)
    messages.push({ role: 'user', content: text })
    // ---- the fixing turn: one retry when the answer is a cut-off deck ----
    let answer = null,
      html = ''
    record.attempts = []
    for (let attempt = 1; attempt <= 2; attempt++) {
      const t0 = Date.now()
      try {
        const r = await chat({ max_tokens: MAX_TOKENS, messages })
        addUsage(MODEL, r.usage)
        writeFileSync(join(dir, `raw-answer${attempt > 1 ? `-${attempt}` : ''}.txt`), r.content)
        writeFileSync(join(dir, `reasoning${attempt > 1 ? `-${attempt}` : ''}.txt`), r.reasoning)
        const h = extract(r.content)
        const complete =
          r.finish === 'stop' &&
          /<\/html>/i.test(h) &&
          countSlides(h) >= Math.min(MIN_SLIDES, countSlides(draftHtml))
        record.attempts.push({
          attempt,
          wallSeconds: (Date.now() - t0) / 1000,
          finish: r.finish,
          usage: r.usage,
          slides: countSlides(h),
          complete,
        })
        answer = r.content
        html = complete ? h : ''
        if (complete || !h) break
      } catch (e) {
        record.attempts.push({
          attempt,
          wallSeconds: (Date.now() - t0) / 1000,
          error: String(e.message).slice(0, 300),
        })
      }
    }
    record.reviewLine = answer ? reviewLine(answer) : null
    if (!html) {
      record.fixed = answer
        ? 'no complete deck in the answer; the review ends'
        : 'the fixing turn failed; the review ends'
      if (answer) messages.push({ role: 'assistant', content: answer })
      break
    }
    messages.push({ role: 'assistant', content: answer })
    const file = join(out, `deck-${n}.html`)
    writeFileSync(file, html)
    pending = {
      round: n,
      dir,
      record,
      version: current,
      named: seen.text ? !!defects : !c.clean,
      defects,
    }
    current = { file, from: `round ${n}` }
    current.check = await check(file)
  }
  copyFileSync(current.file, join(out, 'deck.html'))
  meta.final = { from: current.from, measures: current.check.measures }
  meta.usage = usage
  meta.wallSeconds = (Date.now() - started) / 1000
  writeFileSync(join(out, 'meta.json'), JSON.stringify(meta, null, 2))
  const line = (m) => `b${m.badness} (e${m.errors} nib${m.notInBrief} miss${m.missing})`
  console.log(
    outRun,
    'from',
    draft,
    line(meta.draft),
    '→',
    current.from,
    line(meta.final.measures),
    '|',
    meta.rounds.map((r) => `r${r.round}: ${r.kept ?? r.fixed ?? r.skipped ?? '-'}`).join('; '),
  )
  for (const k of Object.keys(usage)) delete usage[k]
}
await browser.close()
