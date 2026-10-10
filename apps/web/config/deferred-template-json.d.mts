// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'
export function deferredTemplateJson(options: {
  templatesDirectory: string
  allowedImporter: string
  report?: (event: string, details: Record<string, unknown>) => void
}): Plugin
