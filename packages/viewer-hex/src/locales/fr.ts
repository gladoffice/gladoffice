// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notice: 'Ce format ne peut pas être ouvert ; affiché en hexadécimal',
  size: 'Taille : {size}',
  type: 'Type : {type}',
  unknown: 'Inconnu',
  dump: 'Vidage hexadécimal',
} satisfies Record<keyof typeof en, string>
