// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive将在单独的窗口中打开。',
  cloudGoOn: '继续',
  cloudWaiting: '请在Google窗口中继续操作。完成后，窗口会自动关闭。',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: '重新打开窗口',
  cloudWindowDone: '已完成。你可以关闭此窗口。',
  cloudSaveWhere: '要保存到Google Drive中的哪个位置？',
  cloudMyDrive: '我的云端硬盘',
  cloudChooseFolder: '选择文件夹…',
  cloudChanged:
    '在这里打开{name}后，该文件已在Google Drive中被修改。要用你的版本替换它，还是另存为副本？',
  cloudSaveCopy: '另存为副本',
  cloudKept: '你的更改已保留在此设备上。',
  cloudError_offline: '无法连接到Google Drive。请检查网络连接。',
  'cloudError_signed-out': 'Google Drive拒绝了登录请求。',
  cloudError_gone: '该文件已不在Google Drive中，或此Google账号无法打开它。',
  cloudError_denied: 'Google Drive不允许对该文件或文件夹执行此操作。',
  cloudError_busy: 'Google Drive正忙。请过几分钟再试。',
  cloudError_full: '此Google Drive的存储空间已满。',
  'cloudError_google-format':
    '这是Google原生格式的文件。请在Google Drive中将其下载为Office文件，然后打开下载的文件。',
  'cloudError_too-large': '此浏览器无法将超过5 MB的文件保存到Google Drive。',
  cloudError_unconfirmed: 'Google Drive未确认是否已收到完整文件。',
  cloudError_failed: 'Google Drive返回了错误。',
} satisfies Record<keyof typeof en, string>
