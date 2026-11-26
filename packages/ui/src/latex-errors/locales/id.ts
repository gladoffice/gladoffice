// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Rumus ini tidak dapat dibaca. Periksa kode LaTeX.',
  unknownCommand: 'Perintah “{name}” pada karakter ke-{n} tidak dikenal.',
  unknownEnvironment: 'Lingkungan “{name}” pada karakter ke-{n} tidak dikenal.',
  missingClose: 'Tidak ada penutup untuk “{name}” pada karakter ke-{n}.',
  unmatchedClose: 'Tidak ada pembuka yang cocok untuk “{name}” pada karakter ke-{n}.',
  missingArgument: '“{name}” pada karakter ke-{n} memerlukan argumen.',
  missingEnd: 'Lingkungan “{name}” pada karakter ke-{n} tidak diakhiri.',
  badDelimiter: '“{name}” pada karakter ke-{n} tidak dapat digunakan sebagai tanda kurung.',
  unexpected: '“{name}” tidak seharusnya muncul pada karakter ke-{n}.',
} satisfies Record<keyof typeof en, string>
