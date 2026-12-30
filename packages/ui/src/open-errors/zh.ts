// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword: '此文件受密码保护。请先在Office中不带密码保存，然后在此处打开。',
  converterOffline: '此格式需要文档转换器，而此设备上还没有。请连接互联网下载一次，然后重试。',
  encryptionUnsupported: '此文件使用的加密方式GladOffice无法打开。请先在Office中不带密码保存。',
  encryptedDamaged: '此受密码保护的文件已损坏。',
  savedWithoutPassword: '{format}文件在保存时未带密码：只有Word、Excel和PowerPoint文件能保留密码。',
  textInPdfPicture: '以下文字是页面图像的一部分，因此在PDF中无法搜索和复制：{texts}',
} satisfies Record<keyof typeof en, string>
