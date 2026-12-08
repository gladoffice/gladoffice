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
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'Valores rítmicos',
  noteValuesDouble: 'Dobrar',
  noteValuesHalve: 'Reduzir à metade',
  noteValuesTooShort:
    'Algumas notas já têm a menor duração que pode ser escrita (semifusas, 1/64). Não é possível reduzir os valores rítmicos à metade.',
  noteValuesTuplet: 'Uma quiáltera cruzaria uma barra de compasso. Altere primeiro a quiáltera.',
  noteValuesRefused: 'Não é possível alterar os valores rítmicos aqui.',
} satisfies Record<keyof typeof en, string>
