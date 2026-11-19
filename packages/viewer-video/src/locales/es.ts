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
  damaged: 'This file looks damaged or is not a video',
  noPicture: "This browser cannot show this video's picture; the sound still plays",
  noPictureSilent: "This browser cannot show this video's picture",
  saveFailed: 'No se pudo guardar este vídeo en este formato',
  noSound:
    'Este navegador no puede codificar el sonido para {format}: el vídeo guardado no tiene sonido',
  scaledDown:
    'Este navegador no puede codificar {format} con este tamaño de vídeo: se guardó a {width} × {height}',
} satisfies Record<keyof typeof en, string>
