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
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Duración de las notas',
  noteValuesDouble: 'Doblar duración',
  noteValuesHalve: 'Reducir a la mitad',
  noteValuesTooShort:
    'Algunas notas ya tienen la duración mínima que se puede escribir (semifusas, 1/64), así que no se puede reducir la duración a la mitad.',
  noteValuesTuplet:
    'Un grupo de valoración especial cruzaría una barra de compás. Modifica primero el grupo.',
  noteValuesRefused: 'Aquí no se puede cambiar la duración de las notas.',
} satisfies Record<keyof typeof en, string>
