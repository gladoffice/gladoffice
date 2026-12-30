// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Ajustar al ancho (hasta el 100 %)',
  regions: 'Cambiar el foco entre la barra superior y el editor',
  statusBar: 'Barra de estado',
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
  humFileTitle: 'Melodía de un archivo de audio',
  humFileNote:
    'Funciona mejor con una sola voz o un solo instrumento; una mezcla completa con acompañamiento da malos resultados.',
  humFileTooLarge: '{name} supera los 16 MiB.',
  humFileTooLong:
    '{name} dura más de 3 minutos. Elige una grabación más corta con una sola línea melódica.',
  humFileUndecodable:
    'Este navegador no puede leer {name}. Convierte el archivo a WAV o FLAC y vuelve a intentarlo.',
  humFileNothing: 'No se detectó ninguna melodía en {name}.',
  humFileFailed: 'No se pudo transcribir {name}: {reason}',
  noteValues: 'Duración de las notas',
  noteValuesDouble: 'Doblar duración',
  noteValuesHalve: 'Reducir a la mitad',
  noteValuesTooShort:
    'Algunas notas ya tienen la duración mínima que se puede escribir (semifusas, 1/64), así que no se puede reducir la duración a la mitad.',
  noteValuesTuplet:
    'Un grupo de valoración especial cruzaría una barra de compás. Modifica primero el grupo.',
  noteValuesRefused: 'Aquí no se puede cambiar la duración de las notas.',
  refStrip: 'Audio de referencia: {name}',
  refDrag: 'Arrastra la grabación horizontalmente para alinearla con los compases',
  refMissing: 'El audio de referencia {name} no está en este dispositivo',
  refChoose: 'Elegir archivo…',
  refNotSame: 'No es el mismo archivo de antes. La canción ahora usa este archivo.',
  refListen: 'Escuchar',
  refBoth: 'Ambas',
  refScoreOnly: 'Solo partitura',
  refReferenceOnly: 'Solo referencia',
  refMute: 'Silenciar la referencia',
  refVolume: 'Volumen de la referencia',
  refBar1: 'El compás 1 empieza aquí',
  refDetectTempo: 'Detectar el tempo de la grabación',
  refRemove: 'Quitar',
  refFailed: 'No se pudo usar el audio de referencia: {reason}',
  stemsTitle: 'Exportar stems',
  stemsFormat: 'Formato',
  stemsMuted: 'Incluir pistas silenciadas',
  stemsNote:
    'Un ZIP con un archivo por pista, todos de la misma duración. El compresor y el limitador máster se omiten, para poder volver a mezclar los stems.',
  stemsTooBig:
    'los stems ocuparían unos {gb} GB, y su ZIP admite 2 GB. El MP3 ocupa menos, y la línea de comandos de GladOffice escribe cada stem como un archivo aparte',
  stemsLowered:
    'Una pista sonaba demasiado fuerte para su archivo, así que todos los stems tienen {db} dB menos.',
} satisfies Record<keyof typeof en, string>
