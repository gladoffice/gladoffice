// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  'Site name': 'Nome do site',
  'API token': 'Token de API',
  'It needs these permissions: Workers Scripts, Edit, and Account Settings, Read.':
    'Ele precisa destas permissões: Workers Scripts, Edit, e Account Settings, Read.',
  'Create a token': 'Criar um token',
  'Anyone on the internet can open the site.': 'Qualquer pessoa na internet pode abrir o site.',
  Publish: 'Publicar',
  'Publishing…': 'Publicando…',
  'Preparing the files…': 'Preparando os arquivos…',
  '{done} of {total} files sent': 'Arquivos enviados: {done} de {total}',
  'Forget token': 'Esquecer token',
  'The token could not be removed: {error}': 'Não foi possível remover o token: {error}',
  'Your website is online.': 'Seu site está no ar.',
  'A new address can take a minute to answer.':
    'Um endereço novo pode levar um minuto para responder.',
  Open: 'Abrir',
  'The system keychain is not available: the token is kept until you close GladOffice.':
    'O chaveiro do sistema não está disponível: o token é mantido até você fechar o GladOffice.',
  'Use small letters, digits and hyphens for the name, with no hyphen at the ends.':
    'Use letras minúsculas, números e hifens no nome, sem hífen no início nem no fim.',
  'Cloudflare did not accept the token.': 'O Cloudflare não aceitou o token.',
  'The token lacks a permission.': 'Falta uma permissão ao token.',
  'The token reaches several accounts. Create one for a single account.':
    'O token dá acesso a várias contas. Crie um para uma única conta.',
  'Your Cloudflare account has no workers.dev address yet. Open Workers & Pages in its dashboard once, then try again.':
    'Sua conta do Cloudflare ainda não tem um endereço workers.dev. Abra Workers & Pages no painel dele uma vez e tente novamente.',
  'Your account already has a Worker with this name, and this document did not publish it. Choose another name.':
    'Sua conta já tem um Worker com este nome, e ele não foi publicado por este documento. Escolha outro nome.',
  'Cloudflare takes files of up to 25 MB: {file}':
    'O Cloudflare aceita arquivos de até 25 MB: {file}',
  'The website has more than 20,000 files.': 'O site tem mais de 20.000 arquivos.',
  'Cloudflare is busy. Try again later.': 'O Cloudflare está ocupado. Tente novamente mais tarde.',
  'Cloudflare could not be reached. Check your connection.':
    'Não foi possível acessar o Cloudflare. Verifique sua conexão.',
  'Publishing failed: {error}': 'Falha na publicação: {error}',
  'Give it only this repository, with the permissions Contents and Workflows, Read and write.':
    'Dê a ele acesso somente a este repositório, com as permissões Contents e Workflows, Read and write.',
  'Give it only this repository, with the permission Contents, Read and write.':
    'Dê a ele acesso somente a este repositório, com a permissão Contents, Read and write.',
  'Write the repository as owner/name.': 'Escreva o repositório no formato owner/name.',
  'The repository has no such branch. Leave the field empty for its default branch.':
    'O repositório não tem essa branch. Deixe o campo vazio para usar a branch padrão.',
  'Use letters, digits, dots, hyphens and slashes for the folder.':
    'Use letras, números, pontos, hifens e barras na pasta.',
  'GitHub did not accept the token.': 'O GitHub não aceitou o token.',
  'GitHub does not show this repository to the token. Check its name and the token.':
    'O GitHub não mostra este repositório ao token. Verifique o nome dele e o token.',
  'The branch is protected. Choose another branch.':
    'A branch está protegida. Escolha outra branch.',
  'The repository has files that are not from this website ({file}), and nothing was changed. Choose another repository or a new folder in it.':
    'O repositório tem arquivos que não são deste site ({file}), e nada foi alterado. Escolha outro repositório ou uma pasta nova dentro dele.',
  'The website of another document is here. Choose another repository or a new folder in it.':
    'Aqui está o site de outro documento. Escolha outro repositório ou uma pasta nova dentro dele.',
  'GitHub takes files of up to 100 MB: {file}': 'O GitHub aceita arquivos de até 100 MB: {file}',
  'The repository has too many files.': 'O repositório tem arquivos demais.',
  'GitHub is busy or asks for a pause. Try again later.':
    'O GitHub está ocupado ou pede uma pausa. Tente novamente mais tarde.',
  'GitHub could not be reached. Check your connection.':
    'Não foi possível acessar o GitHub. Verifique sua conexão.',
  'The website is in your GitHub repository.': 'O site está no seu repositório do GitHub.',
  'The repository already has this version of the website.':
    'O repositório já tem esta versão do site.',
  Repository: 'Repositório',
  'GitHub token': 'Token do GitHub',
  'Remember the token in this browser, unencrypted':
    'Lembrar o token neste navegador, sem criptografia',
  Options: 'Opções',
  Branch: 'Branch',
  'Default branch': 'Branch padrão',
  'Folder in the repository': 'Pasta no repositório',
  'Publish as': 'Publicar como',
  'Website files': 'Arquivos do site',
  'Astro project': 'Projeto Astro',
  'Hugo project': 'Projeto Hugo',
  'Publish with GitHub Actions': 'Publicar com GitHub Actions',
  'Everyone can see the files of a public repository.':
    'Qualquer pessoa pode ver os arquivos de um repositório público.',
  'Only once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to the repository, then run the workflow again. After that every Publish updates the website.':
    'Só uma vez: adicione os secrets CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID ao repositório e execute o workflow novamente. Depois disso, cada publicação atualiza o site.',
  'Add the secrets': 'Adicionar os secrets',
  'Only once: in Cloudflare, create an application from this repository. After that every Publish updates the website.':
    'Só uma vez: no Cloudflare, crie uma aplicação a partir deste repositório. Depois disso, cada publicação atualiza o site.',
  'Project name': 'Nome do projeto',
  'Build command': 'Comando de build',
  'Root directory': 'Diretório raiz',
  'Articles changed in the repository, left as they are: {count}':
    'Artigos alterados no repositório, deixados como estão: {count}',
  'Edit articles…': 'Editar artigos…',
} satisfies Record<keyof typeof en, string>
