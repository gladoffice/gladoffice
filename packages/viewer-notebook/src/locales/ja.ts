// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'ノートブック',
  emptyNotebook: 'このノートブックにはセルがありません',
  htmlOutput: 'HTML出力',
  notNotebook: 'このファイルは読み込めるJupyterノートブックではありません',
} satisfies Record<keyof typeof en, string>
