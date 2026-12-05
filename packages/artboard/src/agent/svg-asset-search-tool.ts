// SPDX-License-Identifier: Apache-2.0
/**
 * `svg_asset_search`'s definition alone (docs/spec/svg-editor.md, SVG assets, and AI): no
 * code of the search, so an editor's catalog can list it in its first open and load the
 * search (`svg-asset-tools.ts`) on the first call. It lives with the picture search's in
 * `@gladoffice/platform/library-search-tools`, which the PDF editor's catalog reads too.
 */
export { SVG_ASSET_SEARCH_TOOL } from '@gladoffice/platform/library-search-tools'
