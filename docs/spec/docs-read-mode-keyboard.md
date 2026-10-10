<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs reading-mode keyboard ownership

Entering Read Mode through the Ribbon or status bar gives keyboard focus to the
visible Exit Read Mode control. Escape then returns to editing through the existing
owning-root shortcut guard. The transition preserves document content, selection,
dirty state and undo history. The browser test must not move focus after entry to
make Escape work.

Programmatic Read Mode changes do not steal focus from the shell. A user who moves
focus outside the editor before the reading controls mount keeps that focus.
Escape outside the owning root, in a different editor, or during composition must
not exit its reading mode. No global unowned Escape fallback is introduced.

Acceptance criteria in `apps/docs/tests/svelte-docs-read-mode.test.ts`:

- `Docs Read Mode exits with Escape after the Ribbon entry without refocusing`
- `Docs Read Mode exits with Escape after the status bar entry without refocusing`
- `Docs Read Mode keeps another root reading when Escape exits the focused root`
- `Docs Read Mode ignores composing Escape and preserves the next ordinary Escape`
- `Docs programmatic Read Mode preserves external focus and ignores external Escape`
- `Docs Read Mode does not reclaim focus moved to the shell before controls mount`
- `Docs Read Mode does not reclaim focus after its containing document loses focus`
- `Docs Read Mode callbacks invoked outside a root interaction preserve external focus`

The unchanged browser acceptance is `Docs View switches layouts and exits reading
mode without changing the document` in `e2e/web/docs-view.spec.ts`. It uses a real
pointer click followed by Escape and compares the downloaded clean DOCX bytes.
Direct native-root tests cover ownership and document/undo state; page-local
browser prototypes are not rebuilt browser acceptance.
