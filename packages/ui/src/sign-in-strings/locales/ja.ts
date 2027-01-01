// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: '{service}でサインイン',
  useToken: '代わりにアクセストークンを使う',
  signedInAs: '{name}としてサインイン中',
  signedIn: 'サインイン済み',
  signOut: 'サインアウト',
  enterCode: 'GitHubで次のコードを入力してください：',
  copy: 'コピー',
  copied: 'コピーしました',
  openService: '{service}を開く',
  waiting: '{service}の応答を待っています…',
  cancel: 'キャンセル',
  goBack: 'GladOfficeに戻ってください。このページは閉じて構いません。',
  session:
    'システムのキーチェーンを利用できません。サインインはGladOfficeを閉じるまで保持されます。',
  failedDenied: 'サインインは拒否されました。',
  failedExpired: 'サインインの制限時間が過ぎました。もう一度お試しください。',
  failedPort:
    'このコンピューターの別のプログラムがサインインを妨げています。そのプログラムを終了するか、アクセストークンを使ってください。',
  failedOffline: '{service}に接続できませんでした。接続を確認してください。',
  failedBusy: '{service}が混み合っています。しばらくしてからもう一度お試しください。',
  failed: 'サインインに失敗しました：{error}',
  signedOut: 'サインインの有効期限が切れました。もう一度サインインしてください。',
  repository: 'リポジトリ',
  chooseRepository: 'リポジトリを選択',
  loading: '読み込んでいます…',
  createRepository: 'リポジトリを作成',
  allowRepository: 'GladOfficeにリポジトリの使用を許可',
  noRepository:
    'GladOfficeはまだどのリポジトリも使えません。GitHubで1つ選ぶか、先に作成してください。',
  repositoryRefused:
    'GladOfficeはこのリポジトリに書き込めません。「GladOfficeにリポジトリの使用を許可」で選んでください。',
  account: 'アカウント',
  chooseAccount: 'アカウントを選択',
  accountRefused:
    'Cloudflareがこの操作を許可しませんでした。サインアウトしてから、正しいアカウントでサインインしてください。',
  tokenPage: 'GitHubのトークンページを開く',
  tokenRepository: 'そのページでリポジトリを選び、トークンを作成します。',
  tokenPaste: 'ここにトークンを貼り付けてください。',
  importSteps: 'そのページでGitHubと{repository}を選び、Save and Deployを押します。',
} satisfies Record<keyof typeof en, string>
