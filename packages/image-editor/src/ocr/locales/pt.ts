// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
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
} satisfies Record<keyof typeof en, string>
