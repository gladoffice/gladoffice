// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Girar em ângulo personalizado',
  rotateAngleField: 'Ângulo',
  rotateAngleHint:
    'Use um valor positivo para girar no sentido horário e um negativo para girar no sentido anti-horário.',
  transform: 'Transformar',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Arraste um canto para distorcer, Shift+arrastar para dimensionar, arraste dentro para mover',
  textHint: 'Digite e pressione Ctrl+Enter ou clique fora',
  copyPressKeys: 'Não é possível gravar na Área de Transferência aqui. Pressione {keys} em vez disso.',
  removingBackground: 'Removendo o plano de fundo…',
  magneticHint: 'Clique para iniciar, siga a borda; clique duas vezes ou pressione Enter para fechar',
  penHint: 'Clique para adicionar pontos, arraste para pontos suaves; clique no primeiro ponto para fechar',
  warpHint: 'Arraste um ponto para curvar a imagem; Enter aplica, Esc cancela',
  sampleAllLayers: 'Amostrar todas as camadas',
  swapSides: 'Trocar largura e altura',
  foregroundToTransparent: 'Primeiro plano para transparente',
  batchFailed: 'Não foi possível exportar as imagens: {error}',
  batchProgress: '{current} de {total}',
} satisfies Record<keyof typeof en, string>
