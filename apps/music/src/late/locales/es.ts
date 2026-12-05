// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Ajustar al ancho (hasta el 100 %)',
  regions: 'Cambiar el foco entre la barra superior y el editor',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Grabar melodía',
  humCountIn: 'Canta después de la cuenta previa: {beats}',
  humRecording: 'Grabando. Canta o tararea una sola línea melódica.',
  humLevel: 'Nivel de entrada',
  humStop: 'Detener',
  humAnalysing: 'Escuchando la melodía…',
  humSummary: '{notes} notas en {bars} compases, en la tonalidad de {key}',
  humPreview: 'Notas detectadas, compás a compás',
  humGrid: 'Cuadrícula',
  humEighths: 'Corcheas',
  humSixteenths: 'Semicorcheas',
  humOctave: 'Octava',
  humOctaveDown: 'Bajar una octava',
  humOctaveUp: 'Subir una octava',
  humAsSung: 'Tal como se cantó',
  humAsSungTooltip:
    'Escribir las notas tal como se cantaron, sin ajustarlas a la escala de la tonalidad',
  humToKey: 'Transportar a la tonalidad de la partitura ({key})',
  humInsert: 'Insertar',
  humAgain: 'Volver a grabar',
  humDenied:
    'Se denegó el acceso al micrófono. Permítelo para este sitio en los ajustes del navegador y vuelve a intentarlo.',
  humNoMicrophone: 'No se encontró ningún micrófono. Conecta uno y vuelve a intentarlo.',
  humUnsupported: 'Este navegador no puede grabar desde un micrófono.',
  humNothing:
    'No se detectó ninguna melodía. Canta o tararea un poco más fuerte, una nota a la vez.',
  humFailed: 'No se pudo grabar la melodía: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
