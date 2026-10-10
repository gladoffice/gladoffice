// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/zh.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'AI 校验',
    prompt:
      '检查这个表格的问题:1) 公式错误(#REF!、#DIV/0! 等)、引用范围没覆盖全部数据、合计行漏加列;2) 同一列数字和文本混用、日期格式不统一、明显的异常值和重复行;3) 合计与明细对不上、百分比加总不是 100% 等结构问题。列出发现的问题并给出修复建议',
  },
  'sheets.analyze': {
    label: 'AI 分析',
    prompt: '分析这个表格的数据,总结关键发现、趋势和异常',
  },
  'sheets.translate': {
    label: '翻译',
    prompt: '把当前选中区域的文本翻译成{language},并把译文写回原单元格。',
  },
} satisfies AgentPanelSheetsPresetStrings
