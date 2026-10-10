<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs paragraph direction control acceptance

DOCS-071's Home Paragraph controls retain their existing translated accessible
names and Screen Tip labels after the Svelte migration. A mixed-direction
selection exposes both controls even with English chrome. Activating either
control sets every selected paragraph to its requested direction, preserves its
text and selection, and can be undone in one step back to the original document.

Acceptance criterion:

- `Svelte direction buttons expose translated labels and tips and apply undoable LTR and RTL`

`apps/docs/tests/direction.test.ts` mounts the production Svelte Paragraph group
with a real editor, following the existing Paragraph component harness. It checks
the rendered DOM and resulting editor state. The retired React Ribbon source is
not an assertion target; no production UI or translation changes are needed.
