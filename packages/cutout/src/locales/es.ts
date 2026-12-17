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
  denoiseTitle: 'Reducción de ruido inteligente',
  denoiseKeepGrain: 'Conservar el grano',
  denoiseHelp:
    'Reduce el ruido de las fotos tomadas con poca luz o con un ISO alto. Los detalles finos pueden perder nitidez; la opción «Conservar el grano» recupera parte de ellos.',
  denoiseWorking: 'Reduciendo el ruido… {done} de {total}',
  denoiseProgress: 'Reduciendo el ruido… {done} de {total}, tiempo restante: aprox. {time}',
  denoiseFailed: 'La reducción de ruido inteligente no funciona en este dispositivo.',
  denoiseCloseStops:
    'La reducción de ruido inteligente sigue en curso. Si cierras la pestaña, se detendrá y la imagen no se modificará.',
  colorizeTitle: 'Colorear',
  colorizeStrength: 'Intensidad del color',
  colorizeHelp:
    'Colorea una foto en blanco y negro. Los colores son aproximados; si reduces la intensidad, serán más suaves.',
  colorizeFailed: 'La opción «Colorear» no funciona en este dispositivo.',
} satisfies Record<keyof typeof en, string>
