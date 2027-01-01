// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Gerar uma imagem',
  fillTitle: 'Preenchimento generativo',
  prompt: 'Descreva a imagem',
  fillPrompt: 'Descreva o que colocar na seleção',
  shape: 'Forma',
  fromFrame: 'A forma da moldura',
  landscape: 'Paisagem',
  square: 'Quadrada',
  portrait: 'Retrato',
  model: 'ID do modelo',
  cost: 'Gerar envia a descrição para {provider}, seu próprio provedor de IA, que cobra pela imagem.',
  fillCost:
    'Gerar envia a descrição e a parte da imagem ao redor da seleção para {provider}, seu próprio provedor de IA, que cobra pela imagem.',
  generate: 'Gerar',
  cancel: 'Cancelar',
  close: 'Fechar',
  started: 'Generating the picture…',
  working: 'Gerando a imagem… {seconds} s. {provider} ainda pode cobrar se você cancelar.',
  refused:
    '{provider} recusou esta descrição por causa das regras de conteúdo. Altere-a e tente novamente.',
  noPicture:
    '{provider} não enviou nenhuma imagem. Talvez tenha recusado a descrição: altere-a e tente novamente.',
  changed:
    'As configurações de IA mudaram, por isso nada foi enviado. Feche esta janela e tente novamente.',
  change: 'Alterar a imagem existente',
  changePrompt: 'Descreva o que alterar',
  changeCost:
    'Gerar envia a descrição e a imagem existente, recortada como está, mas sem filtros nem forma, para {provider}, seu próprio provedor de IA, que cobra pela imagem.',
  count: 'Imagens para escolher',
  each: '{provider} cobra por cada imagem.',
  choose: 'Escolha a imagem a usar. As outras não são mantidas, e Cancelar descarta todas.',
  option: 'Imagem {number}',
  unreadable: 'Não foi possível ler esta imagem, por isso nada foi enviado.',
} satisfies PictureStrings
