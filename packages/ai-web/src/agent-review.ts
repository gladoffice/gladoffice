// SPDX-License-Identifier: Apache-2.0
/**
 * The visual editors' dock extras (docs/spec/ai.md, Style and self-review in the dock):
 * the line that hands a chosen style to the agent, and Review before finishing, which
 * checks the result after the model's final answer, sends the findings back and keeps the
 * better version (docs/spec/ai.md, Design review).
 */
import {
  boundToolImages,
  type AgentImage,
  type AgentReviewTurn,
  type AgentToolCall,
  type ToolExecution,
} from '@gladoffice/agent-core'

/** Review rounds per run. */
export const MAX_REVIEW_ROUNDS = 2
/** The step row of a review round (agentStepLabel shows it as "Review"). */
export const REVIEW_STEP = 'review'
/** The first line of the one budget-exempt round run after the run budget fired. */
export const LAST_ROUND = '[Last round]'
/** The check's findings sent to the model, in characters. */
const MAX_FINDINGS = 8000
/** The user's words in a request to the vision model, in characters. */
const MAX_BRIEF = 4000

/** A style the user chose in the style picker. */
export interface AgentStyleChoice {
  id: string
  name: string
}

/** The model-facing line a request ends with while a style is chosen. */
export function agentStyleLine(style: AgentStyleChoice): string {
  return `[Style] The user chose the style "${style.name}" (style id: ${style.id}) in the style picker. Design in this style: if you have not read it in this conversation, call style_prompt {"style": "${style.id}"} before you build or restyle, and follow it (colours, type, layout, pictures, tone). Do not pick another style unless the user asks.`
}

interface DocumentReviewOptions {
  /** Runs an editor tool for the review (design_check, render). */
  execute(call: AgentToolCall, signal?: AbortSignal): ToolExecution | Promise<ToolExecution>
  /** The configured model reads pictures. */
  pictures: boolean
  /** The run budget has already asked the run to finish: one last round, then none. */
  overBudget(): boolean
  /** A review step started (no execution) or finished. */
  onStep?(call: AgentToolCall, execution?: ToolExecution): void
  /** The user's words in this conversation, for the fact check. */
  brief?(): string
  /**
   * One request to a model that reads pictures (the configured one, or a text-only model's
   * vision sibling) with the run's system prompt; absent when there is none.
   */
  look?(text: string, images: AgentImage[], signal?: AbortSignal): Promise<string>
  /** Orders the blind comparison (tests fix it). */
  random?(): number
}

interface Measures {
  errors: number
  notInBrief: number
  missing: number
  badness: number
}

function parsed(output: string | undefined): Record<string, unknown> | undefined {
  try {
    const value = output === undefined ? undefined : (JSON.parse(output) as unknown)
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** The check's measures (design_check with a brief), when it gave them. */
function measuresOf(output: string | undefined): Measures | undefined {
  const value = parsed(output)?.measures as Partial<Measures> | undefined
  return value && typeof value.badness === 'number' ? (value as Measures) : undefined
}

/** design_check found no errors, warnings or fact items. */
function isClean(output: string): boolean {
  const value = parsed(output) as
    | {
        valid?: boolean
        errors?: unknown[]
        warnings?: unknown[]
        counts?: { error?: number; warn?: number }
      }
    | undefined
  const measures = measuresOf(output)
  return (
    !!value &&
    value.valid !== false &&
    !value.errors?.length &&
    !value.warnings?.length &&
    !value.counts?.error &&
    !value.counts?.warn &&
    !measures?.notInBrief &&
    !measures?.missing
  )
}

interface Collision {
  n?: number
  page?: number
  ids?: string[]
  message?: string
  fix?: string
}

/** The check's text collisions (`overlap`, `crossing`), by the elements they name. */
function collisionsOf(output: string | undefined): Map<string, Collision> {
  const issues = parsed(output)?.issues
  const out = new Map<string, Collision>()
  if (!Array.isArray(issues)) return out
  for (const issue of issues as (Collision & { check?: string })[])
    if (issue && (issue.check === 'overlap' || issue.check === 'crossing'))
      out.set(`${issue.check}|${issue.page}|${[...(issue.ids ?? [])].sort().join(',')}`, issue)
  return out
}

const collisionLine = (c: Collision) =>
  `- #${c.n ?? '?'} page ${(c.page ?? 0) + 1}: ${c.message ?? ''} -> ${c.fix ?? ''}`

/**
 * Every overlap is a defect: models named them in their Review line and left them (FAQ text
 * overlap, résumé duplicates; 2026-11-05), so the round says so and names one left over.
 */
const OVERLAP_IS_DEFECT =
  'Each overlap or crossing finding is a defect to fix in this turn, never a suggestion: apply the op its fix names (or another that clears the texts) and remove a duplicated text; naming it in the Review line does not fix it.'

/** The concrete defects a review fixes on a page the check measured clean. */
const DEFECT_KINDS =
  'text crossed or touched by a line, rule, dot or shape or by other text, text clipped or off the page, leftovers and notes to the maker, placeholders and empty picture frames, unreadable text, a chart whose lengths do not match its numbers'

/**
 * A crossing is moved or scaled, never fixed by deleting the drawing, and an emptied area is
 * used again (owner decision, 2026-11-09, design bench r34/r35; tools/design-bench/review.mjs).
 */
const KEEP_ART =
  ' A line, drawing or shape crossing text is fixed by moving or scaling it or the text, never by deleting the drawing; when a fix empties an area, enlarge the main visual or the facts left to use it again.'

const critique = (brief: string, previous: boolean) =>
  [
    'You are the eyes of a designer who cannot see pictures. The pictures show their design as drawn: first one contact sheet of every page, numbered from 1, for fill and variety; then close views of pages with findings or with lines near text, findings boxed and numbered.',
    `The user's words: ${brief.slice(0, MAX_BRIEF) || '(none)'}`,
    `Review what you see as section 11 of the design guide says, in two parts. First a line "Defects:" and the concrete defects, page by page: ${DEFECT_KINDS}, facts not in the user's words or missing${previous ? ", and cards, rows or boxes the previous review's fixes emptied: the last picture is the contact sheet from before those fixes, and a card, row or box that held content there and is now empty or holds only a heading is a defect" : ''}. ${previous ? 'Any other' : 'A'} card, row or box with only a label or heading, or otherwise hollow, is a suggestion, not a defect. Quote the text you mean and give each one small fix.${KEEP_ART} For a removed fact, tidy the space it leaves: shrink or remove the emptied card, row or box, let the rest share the space, enlarge the facts left. Type sizes, line breaks, spacing, colour and emphasis are not defects unless the text cannot be read. Write "Defects: none" alone on its line when there is none. Then a line "Suggestions:" and, only for a page without defects, at most one small design move. Never rebuild a page's layout or add new objects. Do not praise and do not invent a problem you cannot see. At most 12 short lines.`,
  ].join('\n\n')

/**
 * The defects part of a critique (docs/spec/ai.md, Design review: A clean page is left alone):
 * the lines after "Defects:" up to "Suggestions:"; an answer without that line is all
 * defects; '' when it names none.
 */
export function critiqueDefects(critique: string): string {
  const lines = critique.trim().split('\n')
  const bare = (line: string) => line.replace(/^[\s*_#>-]+/, '')
  const head = /^defects\b[^:\n]{0,30}:[\s*_]*/i
  const start = lines.findIndex((line) => head.test(bare(line)))
  const end = lines.findIndex((line, i) => i > start && /^suggestions?\b/i.test(bare(line)))
  const part = (
    start < 0
      ? critique
      : [
          bare(lines[start]!).replace(head, ''),
          ...lines.slice(start + 1, end < 0 ? undefined : end),
        ].join('\n')
  ).trim()
  // "none", or one line opening with "none" and saying why ("none. I checked all six pages")
  return /^[\s*_.-]*(?:none|no defects?)(?:[\s*_.]*$|[.;:,]\s[^\n]*$)/i.test(part) ? '' : part
}

const comparison = (brief: string, defects: string) =>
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

/** Why design_check did not restore, by its reason. */
const NOT_RESTORED: Readonly<Record<string, string>> = {
  edited:
    'the user edited the document meanwhile, and the version before them does not hold those edits',
  unchanged: 'they changed nothing',
}

/** The loop's `review` hook for an editor with `design_check` and `render`. */
export function createDocumentReview(options: DocumentReviewOptions) {
  let sequence = 0
  let lastRound = false
  /** The round whose fixes are not judged yet: the measures and the sheet before them. */
  let pending: {
    round: number
    measures?: Measures
    sheet?: AgentImage
    /** The round named a defect: the critique's defects, or the check's findings without one. */
    named: boolean
    defects: string
  } | null = null
  /** The contact sheet before the last kept fixes: boxes they emptied are defects. */
  let previous: AgentImage | undefined
  /** The collisions the last round named, to say which are still there. */
  let named = new Map<string, Collision>()
  const random = options.random ?? Math.random
  return async (round: number, signal?: AbortSignal): Promise<AgentReviewTurn | null> => {
    if (!pending && (round > MAX_REVIEW_ROUNDS || lastRound)) return null
    const step: AgentToolCall = { id: `review-${++sequence}`, name: REVIEW_STEP, input: { round } }
    const run = async (name: string, input: Record<string, unknown>) => {
      try {
        const execution = await options.execute({ id: `${step.id}-${name}`, name, input }, signal)
        return execution.isError ? null : execution
      } catch {
        return null
      }
    }
    const brief = options.brief?.() ?? ''
    const look = options.look
    const sheetOf = (execution: ToolExecution | null) =>
      parsed(execution?.output)?.sheet ? boundToolImages(execution?.images).images[0] : undefined
    /** Which version the vision model prefers, shown blind in random order. */
    const compare = async (before: AgentImage, after: AgentImage, defects: string) => {
      const afterFirst = random() >= 0.5
      try {
        const answer = await look!(
          comparison(brief, defects),
          afterFirst ? [after, before] : [before, after],
          signal,
        )
        const letter = /\b([AB])\b/.exec(answer.trim().split('\n').at(-1) ?? '')?.[1]
        if (!letter) return undefined
        return (letter === 'A') !== afterFirst ? 'before' : 'after'
      } catch {
        return undefined
      }
    }
    /** Judge the last round's fixes and restore the version before them when it was better. */
    const settle = async (): Promise<string> => {
      const before = pending!
      pending = null
      previous = undefined
      const check = await run('design_check', { brief, ...(look ? { sheet: true } : {}) })
      const after = measuresOf(check?.output)
      if (!after || !before.measures) return ''
      const sheet = sheetOf(check)
      // the lower total badness wins; only a tie goes to the blind comparison, only when the
      // round named a defect, and without its answer the earlier version stays (keepFixes in
      // packages/artboard/src/agent/design-review.ts)
      const tie = after.badness === before.measures.badness
      const prefer =
        tie && before.named && look && before.sheet && sheet
          ? await compare(before.sheet, sheet, before.defects)
          : undefined
      const keep = tie ? prefer === 'after' : after.badness < before.measures.badness
      const why = `badness ${before.measures.badness} before, ${after.badness} after${prefer ? `; the vision model preferred the version ${prefer} them` : ''}`
      if (keep) {
        previous = before.sheet
        return `Round ${before.round}'s fixes were kept (${why}).`
      }
      const { restored, reason } =
        parsed((await run('design_check', { restore: true }))?.output) ?? {}
      const result = `Round ${before.round}'s fixes ${tie ? 'were no better' : 'made it worse'} (${why}),`
      if (restored) return `${result} so the app restored the version before them.`
      return `${result} but they stay: ${NOT_RESTORED[String(reason)] ?? 'the version before them could not be restored'}.`
    }
    options.onStep?.(step)
    const settled = pending ? await settle() : ''
    if (round > MAX_REVIEW_ROUNDS || lastRound) {
      options.onStep?.(step, { output: settled || 'No review round left.', summary: '' })
      return null
    }
    // over the budget: one budget-exempt round, then the run ends (docs/spec/ai.md, Run budget)
    const final = options.overBudget()
    if (final) lastRound = true
    const drawn = options.pictures || !!look
    const check = await run('design_check', {
      brief,
      snapshot: true,
      ...(drawn ? { sheet: true, views: true } : {}),
    })
    // every picture for the vision sibling; at most the tool picture limit for the model itself
    const pictures: AgentImage[] = drawn
      ? (Array.isArray(check?.images) ? check.images : []).flatMap(
          (image) => boundToolImages([image]).images,
        )
      : []
    let images: AgentImage[] = options.pictures ? boundToolImages(pictures).images : pictures
    if (options.pictures && !images.length)
      images = boundToolImages((await run('render', { pages: [0] }))?.images).images
    const sheet = sheetOf(check)
    // a model that cannot see gets what its vision sibling saw
    let seen = ''
    if (!options.pictures && look && images.length)
      seen = await look(
        critique(brief, !!previous),
        previous ? [...images, previous] : images,
        signal,
      ).then(
        (text) => text.trim(),
        () => '',
      )
    const shown = options.pictures ? images : []
    const clean = !!check && isClean(check.output)
    const findings = check
      ? check.output.slice(0, MAX_FINDINGS)
      : 'design_check could not run; judge the pictures.'
    const measures = check ? measuresOf(check.output) : undefined
    const collisions = collisionsOf(check?.output)
    const unresolved = [...collisions].filter(([key]) => named.has(key)).map(([, c]) => c)
    named = collisions
    // a page measured clean is left alone unless the critique names a concrete defect
    const zero = measures?.badness === 0
    const defects = seen ? critiqueDefects(seen) : ''
    const untouched = zero && !!seen && !defects
    const skip =
      (!check && !shown.length && !seen) || (clean && !shown.length && !seen) || untouched
    options.onStep?.(step, {
      output: [
        settled,
        untouched
          ? 'design_check measured badness 0 and the second reviewer named no defect, so the result was left as it is.'
          : skip && clean
            ? 'design_check found no errors or warnings.'
            : findings,
      ]
        .filter(Boolean)
        .join('\n'),
      summary: '',
    })
    if (skip) return null
    pending = {
      round,
      ...(measures ? { measures } : {}),
      ...(sheet ? { sheet } : {}),
      named: seen ? !!defects : !clean,
      defects,
    }
    const text = [
      ...(final
        ? [
            `${LAST_ROUND} The run budget is used up, so this is the only review: fix what matters most in one turn of tool calls; the run then ends.`,
          ]
        : []),
      `Round ${round} of ${MAX_REVIEW_ROUNDS}. The app checked the result against the user's words${shown.length ? ' and drew it' : ''}.`,
      ...(settled ? [settled] : []),
      ...(unresolved.length
        ? [
            `Unresolved from the last round: these collisions were named before and are still there. They are defects: fix each one now with the op its finding names, and check that it is gone.\n${unresolved.map(collisionLine).join('\n')}`,
          ]
        : []),
      `design_check: ${findings}`,
      ...(collisions.size ? [OVERLAP_IS_DEFECT] : []),
      ...(shown.length
        ? [
            sheet
              ? 'The pictures show the result as drawn: first one contact sheet of every page, numbered from 1, then close views of the pages with issues or with lines near text, issues boxed and numbered.'
              : 'The pictures show the result as drawn: the pages with issues, boxed and numbered, or else the first page.',
          ]
        : []),
      ...(seen
        ? [
            `A second reviewer that can see looked at the pages for you; it can be wrong, so check each point against the findings and your document:\n${zero ? defects : seen}`,
          ]
        : []),
      zero
        ? `The check measured no defects (badness 0). Fix only the defects ${seen ? 'the second reviewer names' : shown.length ? 'you can see in the pictures' : 'the findings name'} that are concrete: ${DEFECT_KINDS}. Make no design moves and do not rearrange a page: a clean page stays as it is.${KEEP_ART} Start your answer with the one Review line, then fix those defects in one batch of tool calls. When there is none, write the Review line and say the work is done, without calling tools.`
        : `Review the result as section 11 of the design guide says (the review sheet): defects first, then at most one small move on a page without defects. Start your answer with the one Review line, then fix in one batch of tool calls only what the review names; do not restyle what works, never rebuild a page's layout or add new objects.${KEEP_ART} When you remove a fact, tidy the space it leaves with small moves: shrink or remove the emptied card, row or box, let the rest share the space, enlarge the facts left; never leave an empty card or row or a box with only a heading. When nothing needs fixing, write the Review line and say the work is done, without calling tools.`,
    ].join('\n\n')
    return { text, ...(shown.length ? { images: shown } : {}), ...(final ? { final } : {}) }
  }
}
