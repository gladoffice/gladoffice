// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: '搜索命令',
  placeholder: '搜索命令',
  results: '命令',
  noResults: '没有结果',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: '快捷键：{key}',
  contextMenu: '在右键菜单中',
  unavailable: '此处暂不可用',
  runCommand: '运行命令',
  quickAccess: '快捷访问',
  saveAsType: '另存为{format}',
  topBar: '顶栏',
} satisfies Record<keyof typeof en, string>
