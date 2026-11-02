// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Remover plano de fundo',
  method: 'Método',
  oneClick: 'Remover com um clique',
  byColor: 'Por cor',
  original: 'Original',
  result: 'Resultado',
  firstUse: 'Baixa cerca de {size}, uma única vez',
  downloading: 'Baixando… {percent}%',
  finding: 'Detectando o objeto principal…',
  failed: '“Remover com um clique” não funciona neste dispositivo. Tente “Por cor”.',
  cannotChange: 'Esta imagem não pode ser alterada aqui.',
  colorToRemove: 'Cor a remover',
  clickColor: 'Clique na cor a remover',
  tolerance: 'Tolerância',
  fromEdges: 'Somente onde toca as bordas',
  apply: 'Aplicar',
  cancel: 'Cancelar',
  close: 'Fechar',
} satisfies Record<keyof typeof en, string>
