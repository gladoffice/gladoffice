// SPDX-License-Identifier: Apache-2.0
export const CITATION_INSTR_RE: RegExp
export function decodeXml(text: string): string
export function citationFields(xml: string): Array<{ instr: string; code: string; result: string }>
export function citationKind(instr: string): string
export function citationParts(entries: Record<string, Uint8Array>): string[]
export const ZOTERO_CITATION: string
export const ZOTERO_BIBLIOGRAPHY: string
export const MENDELEY_CITATION: string
export const MENDELEY_BIBLIOGRAPHY: string
export const CITAVI_CITATION: string
export const CITATION_FIXTURE: string[]
export const CITATION_FIXTURE_ALL: string[]
export function citationFixtureDocx(options?: { allPlugins?: boolean }): Uint8Array
export function pluginProperties(customXml: string): Record<string, string>
