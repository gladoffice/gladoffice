<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-email

The Email viewer: `.eml` and Outlook `.msg` messages with their headers, body and
attachments; Save As PDF and EML. It also holds two pieces other viewers reuse: the HTML
sanitizer and the small text PDF writer.

## Public API

- `.`: `mountEditor(container, context)` and `EXTENSIONS` (`eml`, `msg`).
- `./message`: the `Message` and `Attachment` shapes both readers return.
- `./mime`: our own MIME reader for eml; `./msg`: msg files via `cfb`; `./eml-write`: a
  message written as eml.
- `./sanitize` (DOMPurify plus removal of remote references) and `./text-pdf` (text on A4
  pages with pdf-lib and the GladOffice fonts), both also used by the Notebook viewer.

The CLI uses `./message`, `./mime`, `./msg` and `./eml-write`.

## Layout

- `src/viewer.svelte.ts`, `src/EmailView.svelte`: the viewer; `src/email-pdf.ts`: Save As
  PDF, loaded on use.
- `src/reader.ts`: what the agent reads and saves (an attachment); `src/i18n.ts`, `src/locales/`: dictionaries;
  `tests/`: unit tests.

## Tests

- `bun run --filter @gladoffice/viewer-email test` and `bun run --filter @gladoffice/viewer-email typecheck`
- E2E: `e2e/web/file-menu-actions.spec.ts` (Save As), `e2e/web/viewers-ai.spec.ts`.

## Rules

- No remote pictures or styles are ever loaded; HTML bodies are sanitized and shown in a
  sandboxed frame; links open only on a click, in a new tab.
- The sanitizer loads only for an HTML body; the PDF writer only on Save As PDF.
- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (Email, Rules, Budgets).
