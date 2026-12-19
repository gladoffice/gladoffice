// SPDX-License-Identifier: Apache-2.0
// Phosphor's regular weight (MIT, see NOTICE.md), every icon's SVG as text: one lazily loaded
// chunk (icons/library.ts).
export default import.meta.glob<string>(
  '../../../../../node_modules/@phosphor-icons/core/assets/regular/*.svg',
  { eager: true, query: '?raw', import: 'default' },
)
