// SPDX-License-Identifier: Apache-2.0
// The template tools' decisions (docs/spec/ai.md, Decisions): asked of the user's provider.
import type { DecisionQuestions, DecisionValue } from '@gladoffice/ai-web/decide'

/**
 * Answers typed questions (docs/spec/ai.md, Decisions), or null when there is no answer;
 * may throw. The app's asks the user's configured provider with `decide()`.
 */
export type Decider = (
  state: DecisionValue,
  questions: DecisionQuestions,
  signal?: AbortSignal,
) => Promise<Record<string, unknown> | null>

/** `decide()` with the user's provider; null without one or without an endpoint (ACP, copy prompt). */
export const userDecider: Decider = async (state, questions, signal) => {
  const [{ getConfiguration, noEndpoint }, { decide }] = await Promise.all([
    import('@gladoffice/ai-web/settings'),
    import('@gladoffice/ai-web/decide'),
  ])
  const configuration = await getConfiguration()
  if (!configuration || noEndpoint(configuration.provider)) return null
  const result = await decide(state, questions, { configuration, ...(signal ? { signal } : {}) })
  return result.answers as Record<string, unknown>
}
