// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'O Google Drive abre em uma janela separada.',
  cloudGoOn: 'Continuar',
  cloudWaiting: 'Continue na janela do Google. Ao terminar, ela fechará automaticamente.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Reabrir a janela',
  cloudWindowDone: 'Pronto. Você pode fechar esta janela.',
  cloudSaveWhere: 'Onde você quer salvar o arquivo no Google Drive?',
  cloudMyDrive: 'Meu Drive',
  cloudChooseFolder: 'Escolher uma pasta…',
  cloudChanged:
    '{name} foi alterado no Google Drive desde que foi aberto aqui. Quer substituí-lo pela sua versão ou salvar sua versão como cópia?',
  cloudSaveCopy: 'Salvar como cópia',
  cloudKept: 'Suas alterações foram mantidas neste dispositivo.',
  cloudError_offline: 'Não foi possível acessar o Google Drive. Verifique a conexão.',
  'cloudError_signed-out': 'O Google Drive não aceitou o login.',
  cloudError_gone:
    'O arquivo não está mais no Google Drive ou esta conta do Google não tem permissão para abri-lo.',
  cloudError_denied: 'O Google Drive não permite essa ação neste arquivo ou pasta.',
  cloudError_busy: 'O Google Drive está ocupado. Tente novamente em alguns minutos.',
  cloudError_full: 'Não há mais espaço neste Google Drive.',
  'cloudError_google-format':
    'Este é um documento do Google. No Google Drive, baixe-o como arquivo do Office e abra o arquivo baixado.',
  'cloudError_too-large':
    'Este navegador não permite salvar arquivos com mais de 5 MB no Google Drive.',
  cloudError_unconfirmed: 'O Google Drive não confirmou o recebimento do arquivo completo.',
  cloudError_failed: 'O Google Drive retornou um erro.',
} satisfies Record<keyof typeof en, string>
