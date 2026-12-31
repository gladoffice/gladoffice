// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle: '此页面用于打开其他网站发送到GladOffice的文件。当前没有网站正在发送文件。',
  openHome: '前往GladOffice',
  openWaiting: '正在等待来自{site}的文件…',
  openAsk: '{site}想在GladOffice中打开{name}',
  openAskMore: '文件将在此设备上打开。当你在GladOffice中保存时，编辑后的文件会发回{site}。',
  openOpen: '打开',
  openCancel: '取消',
  openDone: '完成。可以关闭此标签页了。',
  openKeep: '编辑时请保持此标签页打开',
  openKeepMore: '{name}已在新标签页中打开。在那里保存时，文件会通过此标签页发回{site}。',
  openAgain: '再次打开',
  openDownloadAsk: '要从{site}下载{name}并在GladOffice中打开吗？',
  openDownloadMore: '{site}会知道你下载了该文件。你的编辑不会发回该网站。',
  openDownload: '下载',
  openLoading: '正在从{site}下载{name}…',
  openReady: '{name}已下载',
  openKeepHere: '{name}已在新标签页中打开。可以关闭此标签页了。',
  openFailed: '无法下载{name}。文件可能已不存在，或{site}不允许其他网站读取它。',
  openTryAgain: '重试',
  sentGone: '该文件已不存在。请从网站重新打开。',
  sentSavesBack: '保存{name}时会将其发回{site}。',
  send_closed: '将此文件关联到{site}的标签页已关闭，因此无法发回。你的更改保留在此设备上。',
  send_refused: '{site}未接收该文件。你的更改保留在此设备上。',
  send_silent: '{site}未确认已收到该文件。你的更改保留在此设备上。',
} satisfies Record<keyof typeof en, string>
