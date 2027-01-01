// SPDX-License-Identifier: Apache-2.0
// What the command palette names of the tools. It loads this when it opens: the palette itself is
// fetched on every visit, and these names bring the editors' File menu chunk, which holds the
// helpers of lazily loaded strings.
export { tools } from './registry'
export { shortcuts } from './shortcuts'
export { t } from './strings'
