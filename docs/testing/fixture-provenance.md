<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) GladOffice contributors. -->

# Test adaptations and removed-feature acceptance for the browser fork

These tests are adapted upstream tests, not an unchanged upstream test suite. The
legacy desktop modules below remain outside the browser build. Passing their
isolated tests does not mean hosted accounts or cloud services are part of GladOffice.
The fixture adaptations below preserve production behavior. The separately
documented hosted-provider removal changes production acceptance deliberately.

## Retained security and isolation coverage

- `packages/ai-search/tests/login-url-allowlist.test.ts`: replace mechanically
  collapsed URL fixtures with distinct reserved `example.test` hosts. The real
  allowlist still checks HTTPS, sibling hosts, staging boundaries, deceptive
  suffixes, unrelated domains, IP literals, localhost, and invalid protocols.
  The integration cases intercept every request with their existing fetch stub.
- `packages/ai-search/tests/gladoffice-auth.test.ts`: explicitly configure the
  helper's existing `GSK_BASE_URL` override to a reserved fixture origin. Fetch
  remains mocked; the flow, cookie handling, file permissions, key replacement,
  cancellation, proxy fallback, and polling/expiry assertions remain real.
  Synthetic credentials are confined to temporary `HOME`, `USERPROFILE`, and
  `GLADOFFICE_AUTH_DIR` locations; the real user's credentials are not inspected.
- `packages/ai-search/tests/media-local-path.test.ts`: use disposable home and
  temporary directories that are siblings. The “outside cwd and tmpdir” condition
  is preserved and explicitly asserted, rather than requiring a writable real
  home or accidentally placing the outside fixture within the runtime temp root.
  Extension, traversal, and symlink-boundary assertions remain intact.
- `apps/shell/tests/cloud-projects.test.ts`: configure a local CLI fixture through
  the existing `GSK_CLI_PATH` override rather than relying on a removed installed
  dependency. That fixture throws if executed; the list transport remains the
  pre-existing mock. The real availability gate, account-derived owner tags,
  account-switch rejection, cache deletion, and per-account concurrency logic
  remain under test.
- `packages/ai-web/tests/no-hosted-provider.test.ts`: new regression coverage
  requires exactly Anthropic, OpenAI, Gemini, and custom BYOK providers, rejects
  persisted legacy-provider identifiers, and requires the user's own key for each
  supported provider.

The auth helper's removed default endpoint is unchanged. Reserved fixture URLs
are not production endpoints. Browser provider configuration continues to exclude
hosted accounts entirely.

## Verification of the fixture adaptations

All runs used one Vitest worker:

- Auth URL allowlist, device-code flow, and media path suites: 40 tests passed.
- Shell cloud-project account isolation suite: 9 tests passed.
- New browser provider-exclusion suite: 3 tests passed.
- AI search and browser AI package typechecks: passed.
- Targeted ESLint and `git diff --check`: passed.

## Explicit feature-removal acceptance changes

The user's product requirement removes hosted login, broker credits, and hosted
tool endpoints. Keeping success assertions for those routes would contradict that
requirement. The four formerly failing acceptance cases are therefore replaced
one-for-one with assertions for the browser fork's intended behavior:

1. `chat.test.ts`: the old model-prefix routing case now requires an explicit
   removed-provider error for both model families and proves that `fetch` is never
   called.
2. `stream.test.ts`: the old Anthropic-compatible hosted-route case now requires
   rejection before any fetch, text delta, or tool call.
3. `stream.test.ts`: the old OpenAI-compatible hosted-route case now requires the
   same fail-closed behavior for its model family.
4. `stream.test.ts`: the old Gemini zero-usage/pricing-link reinterpretation case
   now requires the complete provider response text to be emitted unchanged and
   no tool calls to be synthesized. Its ordinary pricing URL uses a reserved
   fixture host. A broker-specific pricing-link detector is removed from the
   production response parser; generic exhausted/insufficient-credit errors retain
   their existing behavior and coverage.

The production legacy adapter now advertises `auth: 'disabled'` and no vision
capability, and throws before endpoint resolution can transmit document contents
or credentials. Its identifier is retained only so old settings receive an
explicit migration error. Supplying an alternate base URL cannot reactivate it.
No hosted endpoint is restored or made configurable by this change.

Supporting acceptance changes are explicit as well:

- Registry tests require the disabled capability and endpoint rejection instead
  of the former proxy mapping and login capability.
- Former hosted billing-attribution tests require no request; direct-provider
  tests still require the retired attribution header to be absent.
- Two generic interleaved-reasoning tests now use the existing custom BYOK adapter
  with a reserved, fetch-mocked URL. Their emitted reasoning, assistant text, and
  wire-payload assertions are unchanged.

Verification after the production removal, using one worker:

- Targeted chat, stream, and registry suites: 148 tests passed.
- Complete `@gladoffice/ai-provider` suite: 400 tests passed across 29 files.
- Package typecheck, targeted ESLint, and `git diff --check`: passed.

No tests were skipped. These are transparent requirement-driven adaptations, not
claims that the removed feature's original success tests pass unchanged.
