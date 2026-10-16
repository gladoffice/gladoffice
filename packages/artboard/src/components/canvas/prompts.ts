// SPDX-License-Identifier: Apache-2.0
// Placeholder prompts (docs/spec/editors.md, Layouts): only the editing canvas shows them.
import { getContext, setContext } from 'svelte'

const KEY = Symbol('artboard-prompts')

/** the canvas shows prompts in empty placeholders, except the one being typed into */
export const providePrompts = (shows: (id: string) => boolean) => setContext(KEY, shows)
export const promptsShown = (): ((id: string) => boolean) | undefined => getContext(KEY)
/** the same, as a `mount` context (tests) */
export const promptsContext = (shows: (id: string) => boolean) => new Map([[KEY, shows]])
