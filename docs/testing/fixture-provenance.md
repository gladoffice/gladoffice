<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (c) GladOffice contributors. -->

# Test fixture adaptations for the browser fork

These tests are adapted upstream tests, not an unchanged upstream test suite. The
legacy desktop modules below remain outside the browser build. Passing their
isolated tests does not mean hosted accounts or cloud services are part of GladOffice.
No production behavior changes are included in this fixture-only patch.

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

The auth helper's removed default endpoint and all production provider defaults
are unchanged. Reserved fixture URLs are not production endpoints.

## Verification for this patch

All runs used one Vitest worker:

- Auth URL allowlist, device-code flow, and media path suites: 40 tests passed.
- Shell cloud-project account isolation suite: 9 tests passed.
- New browser provider-exclusion suite: 3 tests passed.
- AI search and browser AI package typechecks: passed.
- Targeted ESLint and `git diff --check`: passed.

## Remaining incompatibilities intentionally not hidden

Four tests in `packages/ai-provider/tests/chat.test.ts` and `stream.test.ts` still
expect removed legacy-provider behavior:

1. Three routing cases expect the legacy proxy endpoint to be usable. That
   adapter hardcodes the removed endpoint and does not accept the configuration's
   custom base URL. Replacing its resolver with a mock would conceal that contract
   mismatch; restoring the hosted endpoint would violate the browser product scope.
2. One pricing-notice case depends on an obsolete hardcoded legacy-domain
   detector. Its URL fixture was collapsed during rebranding, and the retained
   detector also compares mixed-case text after lowercasing its input. Merely
   changing it to an ordinary credit-exhaustion message would stop exercising the
   intended pricing-link branch.

These four are reported as unresolved legacy-feature conflicts, not silently
skipped or claimed as passed. Browser-only provider configuration is tested
separately above.
