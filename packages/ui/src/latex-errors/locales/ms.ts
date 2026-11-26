// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Formula ini tidak dapat dibaca. Semak kod LaTeX.',
  unknownCommand: 'Arahan “{name}” pada aksara ke-{n} tidak dikenali.',
  unknownEnvironment: 'Persekitaran “{name}” pada aksara ke-{n} tidak dikenali.',
  missingClose: 'Tiada penutup untuk “{name}” pada aksara ke-{n}.',
  unmatchedClose: 'Tiada pembuka yang sepadan dengan “{name}” pada aksara ke-{n}.',
  missingArgument: '“{name}” pada aksara ke-{n} memerlukan argumen.',
  missingEnd: 'Persekitaran “{name}” pada aksara ke-{n} tidak ditamatkan.',
  badDelimiter: '“{name}” pada aksara ke-{n} tidak boleh digunakan sebagai tanda kurung.',
  unexpected: '“{name}” tidak dijangka pada aksara ke-{n}.',
} satisfies Record<keyof typeof en, string>
