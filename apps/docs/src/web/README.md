<!-- SPDX-License-Identifier: Apache-2.0 -->

# Document browser adapters

The suite creates a same-origin iframe per document and imports `mountEditor`. These adapters mount the existing Docs, Markdown and HTML React applications, including their Tiptap and CodeMirror editors. They do not replace the document model or engine.

`EditorHandle.save()` is serialization-only. It does not invoke a picker, download, write recovery data, or clear dirty state. The shell owns Save, Save As, recovery autosave and tabs. Upstream toolbar saves dispatch `gladoffice-save-request`. Docs invokes the original save-plan implementation, while an untouched imported DOCX returns the exact original archive. Markdown and HTML use the existing source-envelope serialization, retaining BOM, newline conventions and untouched source blocks.

HTML preview runs in a nested, opaque-origin sandbox. A preview-only CSP blocks outbound connections, remote images/styles, forms and authored scripts. Pure parse5 sanitization removes authored execution/navigation before adding the fixed visual inspector as a same-origin asset with a fresh nonce and an app-supplied numeric version. Draft and print previews run without scripts. None of these protections rewrite saved source.

Markdown remote images display local placeholders while preserving their authored URLs in the document model and saved source. New inserted images use portable data URLs. Relative image references from disk require reinserting the images because a browser-selected file grants no access to sibling files. WaveDrom renders JSON5-parsed input through a narrow browser entry that excludes the library's unused eval-based DOM loaders.

## Browser limitations

- Password-encrypted DOCX opening/saving, desktop Zotero, native spelling dictionary management, native command-line automation and OS-path operations are unavailable.
- Print uses the browser dialog. Automatic PDF bytes, mixed-paper PDF merging, page-image export, native HTML-to-DOCX layout conversion and HTML altChunk conversion are unavailable. Source OOXML remains preserved; unsupported altChunk contents may not render completely.
- Legacy filesystem AI attachments and cloud-account image/search tools are unavailable. BYOK streaming/chat uses `@gladoffice/ai-web`; the suite's AI settings own provider keys.
- OS-local font metrics fall back to the existing browser canvas measurements and bundled fonts. Optional browser Local Font Access remains user-initiated.
- Browser files remain browser-local. They are not filesystem paths, even where a legacy display field is named `path`.

## Verification

Unit coverage: `cd apps/docs && bunx vitest run tests/web-adapter.test.ts`.
Browser contract coverage: `bunx playwright test --config apps/docs/tests/web/playwright.config.mts` from the repository root. The harness uses the real editors, real DOCX engine and browser platform. It asserts exact clean DOCX bytes; edited DOCX reopen; Markdown BOM/CRLF preservation; HTML source/preview separation and sandbox isolation; no picker on serialization. `GLADOFFICE_CHROMIUM_PATH` may select an installed Chromium executable. Test configurations are not part of the production graph.
