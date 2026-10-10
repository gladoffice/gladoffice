// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: '总结',
    prompt:
      '总结已捕获的选区；如果未捕获任何选区，则总结PDF。只有在范围允许时才能读取更多页面。保持PDF不变。',
  },
  'pdf.key-points': {
    label: '要点',
    prompt: '列出已捕获选区的要点；如果未捕获任何选区，则列出PDF的要点。保持PDF不变。',
  },
  'pdf.review-summary': {
    label: '审阅总结',
    prompt:
      '总结已捕获选区中的问题、疑问和后续事项。没有选区时，读取PDF及其审阅批注。保持PDF不变。',
  },
  'pdf.process-notes': {
    label: '处理批注',
    prompt:
      '在当前范围内读取PDF的审阅批注，并提出下一步行动建议。在应用用户未要求的文档更改前，先询问用户。',
  },
  'pdf.fill-form': {
    label: '填写表单',
    prompt:
      '检查可编辑的表单字段。询问缺失的答案，绝不编造个人信息。只填写用户明确提供的值。绝不签名、保存或导出。',
  },
  'pdf.explain': {
    label: '解释选区',
    prompt: '只解释已捕获的选中文本。保持PDF不变。',
  },
  'pdf.translate': {
    label: '翻译选区',
    prompt:
      '只将已捕获的选中文本翻译成用户要求的语言。如果未指定目标语言，先询问用户。在对话中展示译文，并保持PDF不变，除非用户明确要求替换文本。',
  },
  'pdf.rewrite': {
    label: '改写选区',
    prompt:
      '在不编造事实或改变原意的前提下，提高已捕获选中文本的清晰度。使用选区替换工具，仅在该已捕获选区内应用改写。绝不保存或导出。',
  },
  'pdf.redact': {
    label: '涂黑选区',
    prompt:
      '使用选区涂黑工具，仅对已捕获的选中文本应用真正删除内容的涂黑操作。不要涂黑任何其他内容。绝不保存或导出。告知用户：只有当该操作仍是最新编辑时才能撤销。',
  },
} satisfies AgentPanelPdfPresetStrings
