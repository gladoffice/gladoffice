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
  saveFailed: 'No se pudo guardar este vídeo en este formato',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
