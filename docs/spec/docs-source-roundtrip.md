<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs source roundtrip browser contracts

The central browser suite opens generated DOCX files through the real shell drop
path, edits the actual word processor, and saves through the real download flow.
Node-side DOCX parsing and ZIP inspection validate the downloaded artifact; no
serialization, editor-root or document-operation mocks are used.

Acceptance criteria in `e2e/web/docs-source-roundtrip.spec.ts`:

- `DOCX clean bytes are exact and edited output reopens in the actual word processor`
- `upstream kitchen-sink DOCX fixture retains untouched ZIP parts after a browser edit`

An untouched blank or kitchen-sink file downloads with exactly its original bytes.
After a plain text edit, the blank document's saved text must parse and reopen in
Docs. For the kitchen-sink document, the set of non-directory ZIP members must stay
identical, and every member except `word/document.xml` must retain identical bytes.
The edited document XML must contain the new text through the parser.

These carry forward the two Docs cases from the obsolete standalone browser
harness. Its source files, Markdown/HTML cases and 4194 server are unchanged. Browser
execution uses the existing central preview on 4174 and the shared Playwright
configuration, without project-specific skips or custom servers. Authored tests
must not be reported as browser-verified until that execution succeeds.
