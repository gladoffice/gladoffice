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
  damaged: 'El archivo parece estar dañado o no es un video',
  noPicture:
    'Este navegador no puede mostrar la imagen del video, pero el sonido se sigue reproduciendo',
  noPictureSilent: 'Este navegador no puede mostrar la imagen del video',
  saveFailed: 'No se pudo guardar este vídeo en este formato',
  noSound:
    'Este navegador no puede codificar el sonido para {format}: el vídeo guardado no tiene sonido',
  scaledDown:
    'Este navegador no puede codificar {format} con este tamaño de vídeo: se guardó a {width} × {height}',
} satisfies Record<keyof typeof en, string>
