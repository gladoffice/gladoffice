// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'Diese Formel kann nicht gelesen werden. Prüfen Sie den LaTeX-Code.',
  unknownCommand: 'Unbekannter Befehl „{name}“ an Zeichenposition {n}.',
  unknownEnvironment: 'Unbekannte Umgebung „{name}“ an Zeichenposition {n}.',
  missingClose: '„{name}“ an Zeichenposition {n} wird nicht geschlossen.',
  unmatchedClose: 'Für „{name}“ an Zeichenposition {n} fehlt das passende öffnende Zeichen.',
  missingArgument: 'Für „{name}“ an Zeichenposition {n} fehlt ein Argument.',
  missingEnd: 'Die Umgebung „{name}“ an Zeichenposition {n} wird nicht beendet.',
  badDelimiter: '„{name}“ an Zeichenposition {n} kann nicht als Klammer verwendet werden.',
  unexpected: 'Unerwartetes „{name}“ an Zeichenposition {n}.',
} satisfies Record<keyof typeof en, string>
