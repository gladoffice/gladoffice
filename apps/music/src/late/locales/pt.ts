// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Ajustar à largura (até 100%)',
  regions: 'Alternar o foco entre a barra superior e o editor',
  statusBar: 'Barra de status',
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
  humFileTitle: 'Melodia de um arquivo de áudio',
  humFileNote:
    'A transcrição funciona melhor com uma única voz ou um único instrumento; uma mixagem completa com acompanhamento dá resultados ruins.',
  humFileTooLarge: '{name} tem mais de 16 MiB.',
  humFileTooLong:
    '{name} dura mais de 3 minutos. Escolha uma gravação mais curta com uma única linha melódica.',
  humFileUndecodable:
    'Este navegador não consegue ler {name}. Converta o arquivo para WAV ou FLAC e tente novamente.',
  humFileNothing: 'Nenhuma melodia foi detectada em {name}.',
  humFileFailed: 'Não foi possível transcrever {name}: {reason}',
  noteValues: 'Valores rítmicos',
  noteValuesDouble: 'Dobrar',
  noteValuesHalve: 'Reduzir à metade',
  noteValuesTooShort:
    'Algumas notas já têm a menor duração que pode ser escrita (semifusas, 1/64). Não é possível reduzir os valores rítmicos à metade.',
  noteValuesTuplet: 'Uma quiáltera cruzaria uma barra de compasso. Altere primeiro a quiáltera.',
  noteValuesRefused: 'Não é possível alterar os valores rítmicos aqui.',
  refStrip: 'Áudio de referência {name}',
  refDrag: 'Arraste para os lados para alinhar a gravação aos compassos',
  refMissing: 'O áudio de referência {name} não está neste dispositivo',
  refChoose: 'Escolher arquivo…',
  refNotSame: 'Este arquivo é diferente do anterior. A música agora usa o novo arquivo.',
  refListen: 'Ouvir',
  refBoth: 'Ambas',
  refScoreOnly: 'Só a partitura',
  refReferenceOnly: 'Só a referência',
  refMute: 'Silenciar referência',
  refVolume: 'Volume da referência',
  refBar1: 'O compasso 1 começa aqui',
  refDetectTempo: 'Detectar o andamento da gravação',
  refRemove: 'Remover',
  refFailed: 'Não foi possível usar o áudio de referência: {reason}',
  stemsTitle: 'Exportar stems',
  stemsFormat: 'Formato',
  stemsMuted: 'Incluir faixas silenciadas',
  stemsNote:
    'Um ZIP com um arquivo por faixa, todos com a mesma duração. O compressor e o limitador master ficam de fora, para que os stems possam ser mixados novamente.',
  stemsTooBig:
    'os stems ocupariam cerca de {gb} GB, e o ZIP deles comporta 2 GB. O MP3 é menor, e a linha de comando do GladOffice grava cada stem em um arquivo próprio',
  stemsLowered:
    'Uma faixa estava alta demais para o arquivo, por isso todos os stems ficaram {db} dB mais baixos.',
} satisfies Record<keyof typeof en, string>
