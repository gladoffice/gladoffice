// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Girar con un ángulo personalizado',
  rotateAngleField: 'Ángulo',
  rotateAngleHint:
    'Un ángulo positivo gira en sentido horario y uno negativo en sentido antihorario.',
  transform: 'Transformar',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Arrastra una esquina para deformar, Mayús+arrastrar para escalar, arrastra dentro para mover',
  textHint: 'Escribe y pulsa Ctrl+Entrar o haz clic fuera',
  copyPressKeys: 'Aquí no se puede escribir en el portapapeles. Pulsa {keys} en su lugar.',
  removingBackground: 'Quitando el fondo…',
  magneticHint: 'Haz clic para empezar, sigue el borde; doble clic o Entrar para cerrar',
  penHint: 'Haz clic para añadir puntos, arrastra para puntos suaves; haz clic en el primer punto para cerrar',
  warpHint: 'Arrastra un punto para curvar la imagen; Entrar aplica, Esc cancela',
  sampleAllLayers: 'Muestrear todas las capas',
  swapSides: 'Intercambiar ancho y alto',
  foregroundToTransparent: 'Primer plano a transparente',
  batchFailed: 'No se pudieron exportar las imágenes: {error}',
  batchProgress: '{current} de {total}',
} satisfies Record<keyof typeof en, string>
