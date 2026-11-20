// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Search commands',
  placeholder: 'Search commands',
  results: 'Commands',
  noResults: 'No results',
  shortcut: 'Shortcut: {key}',
  contextMenu: 'In the right-click menu',
  unavailable: 'Not available here right now',
  runCommand: 'Run command',
  quickAccess: 'Quick access',
} satisfies Record<keyof typeof en, string>
