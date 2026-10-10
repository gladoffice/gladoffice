// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import type { zh } from './zh'

export const en = {
  aiOpenAssistant: 'Open AI assistant',
  aiAskBtn: 'Ask AI',
  aiCheckBtn: 'AI Check',
  aiCheckPrompt:
    'Check this sheet for problems: 1) formula errors (#REF!, #DIV/0!, etc.), ranges that do not cover all the data, totals rows missing columns; 2) numbers and text mixed in one column, inconsistent date formats, obvious outliers and duplicate rows; 3) totals that do not match the detail rows, percentage columns that do not add up to 100%. List the issues found and suggest fixes',
  aiAnalyzeBtn: 'AI Analyze',
  aiAnalyzePrompt:
    'Analyze the data in this sheet and summarize key findings, trends, and anomalies',
  aiComposerPlaceholder: 'Ask AI to analyze or update this workbook…',
  aiSend: 'Send',
  aiCancel: 'Cancel',
  aiToolWorkbookContext: 'Read workbook info',
  aiToolReadRange: 'Read range',
  aiToolReadRangeOf: 'Read range {range}',
  aiToolAggregate: 'Aggregate range',
  aiToolAggregateOf: 'Aggregate range {range}',
  aiToolLoadGuide: 'Load guide',
  aiToolLoadGuideOf: 'Load guides {names}',
  aiToolReadFormats: 'Read formats',
  aiToolReadFormatsOf: 'Read formats {range}',
  aiToolSheetFeatures: 'Read sheet feature state',
  aiToolReadCells: 'Read cells',
  aiToolReadCellsCount: 'Read {count} cells',
  aiToolPropose: 'Build change plan',
  aiToolCreateDocument: 'Create new file',
  aiToolCreatedDocument: 'Created {name}',
  aiToolFindCells: 'Find cells',
  aiToolFindCellsOf: 'Found "{query}" ({count} matches)',
  aiToolFindErrors: 'Scanned for formula errors ({count} found)',
  aiToolSelectRange: 'Select range',
  aiToolSelectRangeOf: 'Selected {range}',
  aiToolTracePrecedents: 'Trace precedents',
  aiToolTracePrecedentsOf: 'Traced precedents of {address}',
  aiToolTraceDependents: 'Trace dependents',
  aiToolTraceDependentsOf: 'Traced dependents of {address} ({count})',
} satisfies Record<keyof typeof zh, string>
