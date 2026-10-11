<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs browser entry

The suite creates a same-origin iframe per document and imports `mountEditor` from
`mount.ts`. It mounts the Svelte Docs root (`web-svelte/BrowserDocs.svelte`) around one
Tiptap editor and hands it a `DocsHost` (`host.ts`): the initial DOCX, the shell's
save, open, new and export requests, the title and dirty reports, and the pickers.
Legacy Word (.doc), OpenDocument and RTF files go through the office converter; Markdown, plain text
and HTML go through the Markdown session (`markdown-session.ts`).

`EditorHandle.save()` is serialization-only. It does not invoke a picker, download,
write recovery data, or clear dirty state. The shell owns Save, Save As, recovery
autosave and tabs; Save in the Docs UI only asks the shell (`DocsHost.requestSave`). An
untouched imported DOCX returns the exact original archive. Markdown and text files
keep their BOM, newline conventions and untouched source blocks.

Exports (PDF, page images, HTML, a picture) hand finished bytes to
`DocsHost.exportFile`, which goes through `EditorContext.exportFile` or the platform
export; they never save the document.

## Browser limitations

- Password-encrypted DOCX files, Zotero and the native spelling menu need a desktop
  host. The browser's own context menu (Shift+right-click) offers spelling suggestions.
- Print uses the browser dialog. HTML altChunk conversion is unavailable; source OOXML
  remains preserved, but unsupported altChunk contents may not render completely.
- OS-local font metrics fall back to browser canvas measurements and the bundled fonts.
- Browser files remain browser-local. They are not filesystem paths, even where a
  display field is named `path`.

## Verification

Unit coverage: `cd apps/docs && bunx vitest run tests/web-adapter.test.ts tests/native-web-entry.test.ts`.
Browser coverage runs in the suite E2E (`e2e/web/docs-*.spec.ts`, for example
`docs-source-roundtrip.spec.ts` for exact clean DOCX bytes and edited reopen).
