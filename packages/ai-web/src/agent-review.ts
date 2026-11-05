// SPDX-License-Identifier: Apache-2.0
/**
 * The visual editors' dock extras (docs/spec/ai.md, Style and self-review in the dock):
 * the line that hands a chosen style to the agent, and Review before finishing, which
 * checks the result after the model's final answer and sends the findings back.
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
  /** Runs an editor tool for the review (a read: design_check, render). */
  execute(call: AgentToolCall, signal?: AbortSignal): ToolExecution | Promise<ToolExecution>
  /** The configured model reads pictures. */
  pictures: boolean
  /** The run budget has already asked the run to finish: one last round, then none. */
  overBudget(): boolean
  /** A review step started (no execution) or finished. */
  onStep?(call: AgentToolCall, execution?: ToolExecution): void
}

/** design_check found no errors or warnings. */
function isClean(output: string): boolean {
  try {
    const value = JSON.parse(output) as {
      valid?: boolean
      errors?: unknown[]
      warnings?: unknown[]
      counts?: { error?: number; warn?: number }
    }
    return (
      value.valid !== false &&
      !value.errors?.length &&
      !value.warnings?.length &&
      !value.counts?.error &&
      !value.counts?.warn
    )
  } catch {
    return false
  }
}

/** The loop's `review` hook for an editor with `design_check` and `render`. */
export function createDocumentReview(options: DocumentReviewOptions) {
  let sequence = 0
  let lastRound = false
  return async (round: number, signal?: AbortSignal): Promise<AgentReviewTurn | null> => {
    if (round > MAX_REVIEW_ROUNDS || lastRound) return null
    // over the budget: one budget-exempt round, then the run ends (docs/spec/ai.md, Run budget)
    const final = options.overBudget()
    if (final) lastRound = true
    const step: AgentToolCall = { id: `review-${++sequence}`, name: REVIEW_STEP, input: { round } }
    const run = async (name: string, input: Record<string, unknown>) => {
      try {
        const execution = await options.execute({ id: `${step.id}-${name}`, name, input }, signal)
        return execution.isError ? null : execution
      } catch {
        return null
      }
    }
    options.onStep?.(step)
    const check = await run('design_check', options.pictures ? { overlay: true } : {})
    let images: AgentImage[] = options.pictures ? boundToolImages(check?.images).images : []
    if (options.pictures && !images.length)
      images = boundToolImages((await run('render', { pages: [0] }))?.images).images
    const clean = !!check && isClean(check.output)
    const findings = check
      ? check.output.slice(0, MAX_FINDINGS)
      : 'design_check could not run; judge the pictures.'
    const skip = (!check && !images.length) || (clean && !images.length)
    options.onStep?.(step, {
      output: skip && clean ? 'design_check found no errors or warnings.' : findings,
      summary: '',
    })
    if (skip) return null
    const text = [
      ...(final
        ? [
            `${LAST_ROUND} The run budget is used up, so this is the only review: fix what matters most in one turn of tool calls; the run then ends.`,
          ]
        : []),
      `Round ${round} of ${MAX_REVIEW_ROUNDS}. The app checked the result${images.length ? ' and drew it' : ''}.`,
      `design_check: ${findings}`,
      ...(images.length
        ? [
            'The pictures show the result as drawn: the pages with issues, boxed and numbered, or else the first page.',
          ]
        : []),
      'Look at it as the user will. Fix only real problems with your tools: the errors and warnings above, text that overlaps, is cut off or hard to read, empty or placeholder content, a broken layout, a chosen style not followed. Do not redo or restyle what works. When nothing needs fixing, reply in one short sentence that the work is done, without calling tools.',
    ].join('\n\n')
    return { text, ...(images.length ? { images } : {}), ...(final ? { final } : {}) }
  }
}
