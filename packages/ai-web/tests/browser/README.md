<!-- SPDX-License-Identifier: Apache-2.0 -->

# Real-browser AI boundary tests

Run from the repository root:

```
bunx playwright test -c packages/ai-web/tests/browser/playwright.config.ts --project=firefox
```

The configuration also defines Chromium and WebKit projects. Use Playwright's normal browser installation or `PLAYWRIGHT_FIREFOX_EXECUTABLE_PATH` for a supplied Firefox binary.

These tests load the real AI settings/client/platform modules in two same-origin frames and use the actual HTML preview sanitizer in an opaque sandbox. The server applies the shipped Content Security Policy. They verify shared session-only configuration while IndexedDB throws, opaque-preview isolation, and cross-frame revocation when deletion of a remembered key fails.

Only synthetic credentials are used. All provider requests and preflights are intercepted and answered locally; any other non-local request is aborted and fails the test. No real provider or API key is needed. Browser profiles and their synthetic stored credentials are disposable Playwright test contexts. These tests exercise browser boundaries rather than the full office-editor UI; suite integration tests remain a separate gate.
