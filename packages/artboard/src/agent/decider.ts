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

/**
 * `decide()` with the user's usable provider, read now (a settings change or the run's end
 * aborts it); null without one or without an endpoint (ACP, copy prompt).
 */
export const userDecider: Decider = async (state, questions, signal) => {
  const { withUsableConfiguration, noEndpoint } = await import('@gladoffice/ai-web/settings')
  return withUsableConfiguration(async (configuration, changed) => {
    if (noEndpoint(configuration.provider)) return null
    const { decide } = await import('@gladoffice/ai-web/decide')
    const run = AbortSignal.any([changed, signal ?? changed])
    return (await decide(state, questions, { configuration, signal: run })).answers
  })
}
