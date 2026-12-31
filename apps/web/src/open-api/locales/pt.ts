// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Esta página abre arquivos que outros sites enviam ao GladOffice. Nenhum site está enviando um agora.',
  openHome: 'Ir para o GladOffice',
  openWaiting: 'Aguardando o arquivo de {site}…',
  openAsk: '{site} quer abrir {name} no GladOffice',
  openAskMore:
    'O arquivo é aberto neste dispositivo. Quando você o salvar no GladOffice, o arquivo editado voltará para {site}.',
  openOpen: 'Abrir',
  openCancel: 'Cancelar',
  openDone: 'Concluído. Você pode fechar esta guia.',
  openKeep: 'Mantenha esta guia aberta enquanto edita',
  openKeepMore:
    '{name} foi aberto em uma nova guia. Quando você o salvar lá, ele voltará para {site} por esta guia.',
  openAgain: 'Abrir novamente',
  openDownloadAsk: 'Baixar {name} de {site} e abrir no GladOffice?',
  openDownloadMore: '{site} vê que você baixa o arquivo. Suas edições não voltam para lá.',
  openDownload: 'Baixar',
  openLoading: 'Baixando {name} de {site}…',
  openReady: '{name} foi baixado',
  openKeepHere: '{name} foi aberto em uma nova guia. Você pode fechar esta.',
  openFailed:
    'Não foi possível baixar {name}. Talvez ele não exista mais, ou {site} não permita que outros sites o leiam.',
  openTryAgain: 'Tentar novamente',
  sentGone: 'O arquivo não está mais lá. Abra-o pelo site novamente.',
  sentSavesBack: 'Ao salvar {name}, ele é enviado de volta para {site}.',
  send_closed:
    'A guia que liga este arquivo a {site} está fechada, por isso ele não pode ser enviado de volta. Suas alterações são mantidas neste dispositivo.',
  send_refused: '{site} não aceitou o arquivo. Suas alterações são mantidas neste dispositivo.',
  send_silent:
    '{site} não confirmou que recebeu o arquivo. Suas alterações são mantidas neste dispositivo.',
} satisfies Record<keyof typeof en, string>
