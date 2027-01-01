// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Entrar com {service}',
  useToken: 'Usar um token de acesso em vez disso',
  signedInAs: 'Conectado como {name}',
  signedIn: 'Conectado',
  signOut: 'Sair',
  enterCode: 'Digite este código no GitHub:',
  copy: 'Copiar',
  copied: 'Copiado',
  openService: 'Abrir {service}',
  waiting: 'Aguardando {service}…',
  cancel: 'Cancelar',
  goBack: 'Volte ao GladOffice. Você pode fechar esta página.',
  session:
    'O chaveiro do sistema não está disponível: a sessão é mantida até você fechar o GladOffice.',
  failedDenied: 'O login foi recusado.',
  failedExpired: 'O tempo para o login acabou. Tente novamente.',
  failedPort:
    'Outro programa neste computador bloqueia o login. Feche-o ou use um token de acesso.',
  failedOffline: 'Não foi possível acessar {service}. Verifique sua conexão.',
  failedBusy: '{service} está ocupado. Tente novamente mais tarde.',
  failed: 'Falha no login: {error}',
  signedOut: 'Sua sessão terminou. Entre novamente.',
  repository: 'Repositório',
  chooseRepository: 'Escolher um repositório',
  loading: 'Carregando…',
  createRepository: 'Criar um repositório',
  allowRepository: 'Permitir que o GladOffice use um repositório',
  noRepository:
    'O GladOffice ainda não pode usar nenhum repositório. Escolha um no GitHub ou crie um primeiro.',
  repositoryRefused:
    'O GladOffice não pode gravar neste repositório. Escolha-o com “Permitir que o GladOffice use um repositório”.',
  account: 'Conta',
  chooseAccount: 'Escolher uma conta',
  accountRefused: 'A Cloudflare não permitiu isso. Saia e depois entre na conta certa.',
  tokenPage: 'Abrir a página de tokens no GitHub',
  tokenRepository: 'Escolha o repositório lá e crie o token.',
  tokenPaste: 'Cole o token aqui.',
  importSteps: 'Lá, escolha GitHub e {repository} e clique em Save and Deploy.',
} satisfies Record<keyof typeof en, string>
