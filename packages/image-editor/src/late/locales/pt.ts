// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Girar em ângulo personalizado',
  rotateAngleField: 'Ângulo',
  rotateAngleHint:
    'Use um valor positivo para girar no sentido horário e um negativo para girar no sentido anti-horário.',
  transform: 'Transformar',
  adjustments: 'Ajustes',
  imageRotation: 'Rotação da imagem',
  ocrMenu: 'Reconhecer texto (OCR)',
  ocrTitle: 'Reconhecer texto',
  ocrLanguage: 'Idioma',
  ocrArea: 'Área',
  ocrAreaSelection: 'Seleção',
  ocrAreaWhole: 'Imagem inteira',
  ocrRecognise: 'Reconhecer',
  ocrRecognising: 'Reconhecendo texto… {percent}',
  ocrResult: 'Texto reconhecido',
  ocrNothing: 'Nenhum texto encontrado.',
  ocrFailed: 'Não foi possível reconhecer o texto. Verifique a conexão e tente novamente.',
  ocrCopied: 'Copiado',
  ocrAddLayers: 'Adicionar como camadas de texto',
  aiFill: 'AI',
  aiFillHint:
    'Remove objetos ou imperfeições com um modelo de IA. O modelo é baixado no primeiro uso (cerca de 14 MB).',
  aiFillHintInApp: 'Remove objetos ou imperfeições com um modelo de IA.',
  searchCommands: 'Buscar comandos',
  regions: 'Alternar o foco entre a barra superior e o editor',
} satisfies Record<keyof typeof en, string>
