// SPDX-License-Identifier: Apache-2.0
// Counting, changing and comparing plain text (docs/spec/tools.md, Text)
export { countText, type TextCounts } from './counts'
export { changeCase, type TextCase } from './case'
export { changeLines, removeDuplicateLines, removeEmptyLines, sortLines, trimLines } from './lines'
export { compareTexts, type ComparedLine, type ComparedRow, type TextPart } from './compare'
