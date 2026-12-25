// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Diese Datei ist mit einem Kennwort geschützt. Speichern Sie sie zuerst in Office ohne Kennwort und öffnen Sie sie dann hier.',
  converterOffline:
    'Für dieses Format ist der Dokumentkonverter nötig, der noch nicht auf diesem Gerät ist. Stellen Sie einmal eine Internetverbindung her, um ihn herunterzuladen, und versuchen Sie es dann erneut.',
  encryptionUnsupported:
    'Diese Datei verwendet eine Verschlüsselung, die GladOffice nicht öffnen kann. Speichern Sie sie zuerst in Office ohne Kennwort.',
  encryptedDamaged: 'Diese kennwortgeschützte Datei ist beschädigt.',
  savedWithoutPassword:
    'Die {format}-Datei wurde ohne Kennwort gespeichert: Nur Word-, Excel- und PowerPoint-Dateien können eines behalten.',
  textInPdfPicture:
    'Suchen und Kopieren finden diesen Text im PDF nicht, da er Teil des Seitenbilds ist: {texts}',
} satisfies Record<keyof typeof en, string>
