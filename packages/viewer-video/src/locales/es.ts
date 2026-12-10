// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Vídeo',
  play: 'Reproducir',
  pause: 'Pausa',
  frameBack: 'Fotograma anterior',
  frameForward: 'Fotograma siguiente',
  position: 'Posición',
  speed: 'Velocidad',
  volume: 'Volumen',
  mute: 'Silenciar',
  unmute: 'Activar el sonido',
  fullScreen: 'Pantalla completa',
  exitFullScreen: 'Salir de pantalla completa',
  markStart: 'Fijar inicio',
  markEnd: 'Fijar fin',
  clearPart: 'Borrar fragmento',
  part: 'Fragmento {start} – {end}',
  saveFrame: 'Guardar fotograma como PNG',
  editFrame: 'Editar fotograma en Imagen',
  cannotPlay: 'Este vídeo no se puede reproducir en este navegador',
  damaged: 'Este archivo parece dañado o no es un vídeo',
  noPicture:
    'Este navegador no puede mostrar la imagen del vídeo, pero el sonido sigue reproduciéndose',
  noPictureSilent: 'Este navegador no puede mostrar la imagen del vídeo',
  saveFailed: 'No se pudo guardar este vídeo en este formato',
  noSound:
    'Este navegador no puede codificar el sonido para {format}: el vídeo guardado no tiene sonido',
  scaledDown:
    'Este navegador no puede codificar {format} con este tamaño de vídeo: se guardó a {width} × {height}',
  // English until translated
  opusSound:
    'El audio se codificó en Opus porque este navegador no puede codificar en AAC. Es posible que algunos reproductores y aplicaciones no puedan reproducirlo',
  installAdvice:
    'Para añadir compatibilidad con MP4 (H.264 y AAC), ejecuta {command} en una terminal y reinicia GladOffice.',
  installAdviceGeneric:
    'Para añadir compatibilidad con MP4 (H.264 y AAC), instala los complementos «bad» de GStreamer de tu distribución y reinicia GladOffice.',
} satisfies Record<keyof typeof en, string>
