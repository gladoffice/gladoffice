// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Quitar fondo',
  method: 'Método',
  oneClick: 'Quitar con un clic',
  byColor: 'Por color',
  original: 'Original',
  result: 'Resultado',
  firstUse: 'Descarga única de unos {size}',
  downloading: 'Descargando… {percent}%',
  finding: 'Detectando el sujeto…',
  failed: '«Quitar con un clic» no funciona en este dispositivo. Prueba «Por color».',
  cannotChange: 'Esta imagen no se puede cambiar aquí.',
  colorToRemove: 'Color que se quitará',
  clickColor: 'Haz clic en el color que quieres quitar',
  tolerance: 'Tolerancia',
  fromEdges: 'Solo donde toca los bordes',
  apply: 'Aplicar',
  cancel: 'Cancelar',
  close: 'Cerrar',
  upscaleTitle: 'Ampliación y mejora inteligentes',
  upscaleScale: 'Modo',
  upscale2x: 'Ampliar 2×',
  upscale4x: 'Ampliar 4×',
  upscaleKeep: 'Mejorar (mantener el tamaño)',
  upscaleSizes: '{before} → {after}',
  upscalePixels: '{width} × {height} px',
  upscaleTooLarge: 'Demasiado grande: máximo {max} px por lado',
  upscaleHelp:
    'Hace que los bordes y las texturas se vean nítidos, pero no recupera detalles que no están en la imagen.',
  upscaleBefore: 'Antes',
  upscaleAfter: 'Después',
  upscalePreviewing: 'Creando la vista previa…',
  upscaleWorking: 'Ampliando… {done} de {total}',
  upscaleFailed: 'La ampliación no funciona en este dispositivo.',
  upscaleProgress: 'Ampliando… {done} de {total}, tiempo restante: aprox. {time}',
  upscaleEstimate: 'Aproximadamente {time} en este dispositivo',
  upscaleDownloadFailed:
    'No se pudo descargar el modelo. Comprueba la conexión y vuelve a intentarlo.',
  retry: 'Reintentar',
  upscaleCloseStops:
    'La operación «Ampliación y mejora inteligentes» sigue en curso. Si cierras la pestaña, se detendrá y la imagen no cambiará.',
  denoiseTitle: 'Smart Denoise',
  denoiseKeepGrain: 'Keep grain',
  denoiseHelp:
    'Removes noise from photos taken in low light or at high ISO. Fine detail may soften; Keep grain brings some back.',
  denoiseWorking: 'Denoising… {done} of {total}',
  denoiseProgress: 'Denoising… {done} of {total}, about {time} left',
  denoiseFailed: 'Smart Denoise does not work on this device.',
  denoiseCloseStops:
    'Smart Denoise is still running. Closing the tab stops it, and the picture is not changed.',
  colorizeTitle: 'Colorize',
  colorizeStrength: 'Colour strength',
  colorizeHelp:
    'Colours a black and white photo. The colours are a guess; a lower strength gives softer colours.',
  colorizeFailed: 'Colorize does not work on this device.',
} satisfies Record<keyof typeof en, string>
