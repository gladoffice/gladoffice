// SPDX-License-Identifier: Apache-2.0
// The loaders of parts the editor opens on use: Smart Upscale & Enhance, Smart Denoise and
// Colorize, the shortcuts list and the command search. They live in the long-actions chunk,
// which the editor fetches while idle (docs/spec/image-editor.md, Budgets): a dynamic import
// carries the list of every file its part needs, and in the editor's own chunk those lists
// were the first open's (apps/web/config/shared-helpers.ts, imageOnUse).
export const upscaleCommand = () => import('../size/upscale-command')
export const colorizeCommand = () => import('../size/colorize-command')
export const shortcutsDialog = () => import('../ShortcutsDialog.svelte')
export const commandSearch = () => import('./command-search')
