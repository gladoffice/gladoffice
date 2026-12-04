// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Ajustar à largura (até 100%)',
  regions: 'Alternar o foco entre a barra superior e o editor',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Gravar melodia',
  humCountIn: 'Cante após a contagem inicial: {beats}',
  humRecording: 'Gravando. Cante ou cantarole uma única linha melódica.',
  humLevel: 'Nível de entrada',
  humStop: 'Parar',
  humAnalysing: 'Ouvindo a melodia…',
  humSummary: '{notes} notas em {bars} compassos, cantadas em {key}',
  humPreview: 'Notas ouvidas, compasso por compasso',
  humGrid: 'Grade',
  humEighths: 'Colcheias',
  humSixteenths: 'Semicolcheias',
  humOctave: 'Oitava',
  humOctaveDown: 'Uma oitava abaixo',
  humOctaveUp: 'Uma oitava acima',
  humAsSung: 'Como foi cantada',
  humAsSungTooltip: 'Escrever as notas como foram cantadas, sem ajustá-las à escala da tonalidade',
  humToKey: 'Transpor para a tonalidade da partitura ({key})',
  humInsert: 'Inserir',
  humAgain: 'Gravar novamente',
  humDenied:
    'O acesso ao microfone foi negado. Permita o acesso para este site nas configurações do navegador e tente novamente.',
  humNoMicrophone: 'Nenhum microfone encontrado. Conecte um microfone e tente novamente.',
  humUnsupported: 'Este navegador não consegue gravar pelo microfone.',
  humNothing:
    'Nenhuma melodia foi detectada. Cante ou cantarole um pouco mais alto, uma nota de cada vez.',
  humFailed: 'Não foi possível gravar a melodia: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
