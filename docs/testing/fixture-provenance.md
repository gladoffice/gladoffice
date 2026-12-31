<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) Tom Chen & GladOffice contributors. -->

# Tests that keep hosted accounts out

GladOffice has no hosted login, broker credits or hosted tool endpoints; GenOffice had. The
package that held those adapters is gone from this repository, and its adapted tests with it. What
still guards the decision:

- `packages/ai-web/tests/no-hosted-provider.test.ts`: the app offers only the user's own
  provider (Anthropic, OpenAI, Gemini or a custom endpoint, each with the user's own key), a local
  agent and the copied prompt; a saved identifier of a retired hosted provider is refused.

What was removed and how old settings are treated: [`ai-provider-retirement.md`](../spec/ai-provider-retirement.md).
