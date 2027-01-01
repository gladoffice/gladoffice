// SPDX-License-Identifier: Apache-2.0
export const CODE_PAGE_POLICY: string
export const CODE_PAGE_SHOW: string
export const CODE_SCRIPT_SOURCES: string
export const GUARD: string
export const GUARDED_PAGE_POLICY: string
export function showGuarded(scripts: readonly string[], content: string): string
export function inlineScript(code: string): string
export function svgRecordScripts(appOrigins: readonly string[], recorder: string): string[]
export function contentReceiver(appOrigins: readonly string[] | null, show: string): string
