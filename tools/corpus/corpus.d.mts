// SPDX-License-Identifier: Apache-2.0
export const corpusDirs: string[]
export const OFFICE_CORPUS: string
export function mainCheckoutParent(): string
export function corpusFiles(pattern: RegExp, dirs?: string[]): string[]
export function noteProgress(file: string): void
export class CorpusTimeout extends Error {}
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T>
export function xmllintAvailable(): boolean
export function malformedParts(parts: Record<string, Uint8Array | string>): string[]
export function packageProblems(entries: Record<string, Uint8Array>, only?: Set<string>): string[]
export function failureClass(message: unknown): string
export function tally(keys: Iterable<string>): Record<string, number>
export function writeReport(report: unknown): void
export function stackTop(error: unknown): string
export function referencedParts(entries: Record<string, Uint8Array>): Set<string>
