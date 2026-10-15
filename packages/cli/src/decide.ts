// SPDX-License-Identifier: Apache-2.0
// Jev for the CLI's decisions (docs/spec/ai.md, Outside agents: CLI and MCP, Decisions):
// opt-in through the environment only; any failure leaves the rules' answer.
import {
  callJev,
  JEV_OPENROUTER_URL,
  JEV_TYPESAFE_URL,
  JevError,
  type DecisionQuestions,
  type DecisionValue,
} from '../../ai-web/src/jev'
import type { Warning } from './result'

/** One decision, retries included, gives up after this long. */
const TIMEOUT_MS = 30_000

export interface Decided {
  /** the answers by question id; null when the rules decide */
  answers: Record<string, unknown> | null
  decisions: 'jev' | 'rules'
  /** set when Jev was configured but did not answer */
  warning?: Warning
}

/**
 * Where decisions go: null without `GLADOFFICE_DECISIONS=jev`; TypeSafe's own API when
 * `TYPESAFE_API_KEY` is set, else OpenRouter with `OPENROUTER_API_KEY`; 'no-key' when
 * neither is. A key alone never opts in.
 */
export function jevEndpoint(
  env: NodeJS.ProcessEnv,
): { url: string; apiKey: string } | 'no-key' | null {
  if (env.GLADOFFICE_DECISIONS?.trim().toLowerCase() !== 'jev') return null
  const typesafe = env.TYPESAFE_API_KEY?.trim()
  if (typesafe) return { url: JEV_TYPESAFE_URL, apiKey: typesafe }
  const openrouter = env.OPENROUTER_API_KEY?.trim()
  if (openrouter) return { url: JEV_OPENROUTER_URL, apiKey: openrouter }
  return 'no-key'
}

const failed = (reason: string): Decided => ({
  answers: null,
  decisions: 'rules',
  warning: {
    code: 'decision_failed',
    message: `${reason} The rules decided instead.`,
    suggestion:
      'check GLADOFFICE_DECISIONS and TYPESAFE_API_KEY or OPENROUTER_API_KEY, or unset GLADOFFICE_DECISIONS to decide by the rules',
  },
})

/** Every open question of one command in one request; the rules' answer on any failure. */
export async function decide(
  env: NodeJS.ProcessEnv,
  state: DecisionValue,
  questions: DecisionQuestions,
): Promise<Decided> {
  const endpoint = jevEndpoint(env)
  if (!endpoint || !Object.keys(questions).length) return { answers: null, decisions: 'rules' }
  if (endpoint === 'no-key')
    return failed('GLADOFFICE_DECISIONS=jev needs TYPESAFE_API_KEY or OPENROUTER_API_KEY.')
  try {
    const result = await callJev({
      ...endpoint,
      state,
      questions,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    return { answers: result.answers as Record<string, unknown>, decisions: 'jev' }
  } catch (err) {
    // fixed text only: never the response or the key
    return failed(
      err instanceof JevError ? err.message : 'The decision service did not answer in time.',
    )
  }
}
