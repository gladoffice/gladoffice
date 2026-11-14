// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Desenho',
  fit: 'Ajustar',
  zoomIn: 'Aumentar zoom',
  zoomOut: 'Diminuir zoom',
  layers: 'Camadas',
  lightGround: 'Fundo claro',
  darkGround: 'Fundo escuro',
  errorTooLarge: 'Este desenho é grande demais para ser exibido',
  errorUnreadable: 'Este arquivo não é um desenho DXF que o GladOffice possa ler',
  saveFailed: 'Não foi possível salvar este desenho neste formato',
  pdfTextLeftOut:
    'Parte do texto usa caracteres que a fonte do PDF não consegue escrever e foi omitida',
} satisfies Record<keyof typeof en, string>
