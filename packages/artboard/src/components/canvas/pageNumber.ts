// SPDX-License-Identifier: Apache-2.0
// The number of the page being drawn, for slide number fields (docs/spec/editors.md).
import { getContext, setContext } from 'svelte'

const KEY = Symbol('oab-page-number')

export const providePageNumber = (get: () => number | undefined) => setContext(KEY, get)
export const pageNumber = (): (() => number | undefined) | undefined => getContext(KEY)

export { withPageNumber } from '../../text/field'
