// SPDX-License-Identifier: Apache-2.0
// stylepick's engine behind the editors' one adapter (docs/spec/editors.md, Applying a
// style): the only module that knows the engine's own API. It is one chunk that knows its
// own address, so the preview worker imports the very file the page loaded and the second
// load comes from the HTTP cache instead of a copy bundled into the worker.
import type { StyleEngine } from '@gladoffice/artboard/style-service'
import { applyStyle, resolveStyle, type ResolvedStyle } from '@gladoffice/stylepick/engine'

/** the engine as the style service and the preview worker call it */
export const engine: StyleEngine<ResolvedStyle> = { resolveStyle, applyStyle }

/** this chunk's URL (in development, this module's) */
export const engineUrl: string = import.meta.url
