// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. The Sheets AI ribbon prompts, copied verbatim from
// apps/sheets/src/renderer/i18n/{ai,app}/en.ts for the trusted dock registry.
/** Exact English label/prompt source of the Sheets registry. IDs are not translated. */
export const agentPanelSheetsPresetEnglish = {
  'sheets.check': {
    label: 'AI Check',
    prompt:
      'Check this sheet for problems: 1) formula errors (#REF!, #DIV/0!, etc.), ranges that do not cover all the data, totals rows missing columns; 2) numbers and text mixed in one column, inconsistent date formats, obvious outliers and duplicate rows; 3) totals that do not match the detail rows, percentage columns that do not add up to 100%. List the issues found and suggest fixes',
  },
  'sheets.analyze': {
    label: 'AI Analyze',
    prompt: 'Analyze the data in this sheet and summarize key findings, trends, and anomalies',
  },
  // the Translate entries are labelled with each target language's own name
  'sheets.translate': {
    prompt:
      'Translate the text in the selected range into {language} and write the translations back to the same cells.',
  },
} as const

type English = typeof agentPanelSheetsPresetEnglish
export type AgentPanelSheetsPresetStrings = {
  [Id in keyof English]: { [Field in keyof English[Id]]: string }
}
