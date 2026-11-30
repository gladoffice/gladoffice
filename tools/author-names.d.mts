// SPDX-License-Identifier: Apache-2.0
export declare const CLAUDE_EFFORTS: string[]
export declare function claudeNameProblem(author: string): string | null
export declare function readUnknownAuthors(file?: string): Record<string, Record<string, string>>
export declare function authorNameProblem(
  library: string,
  id: string,
  author: string,
  unknown?: Record<string, Record<string, string>>,
): string | null
