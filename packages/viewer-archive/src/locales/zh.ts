// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: '压缩包条目',
  filter: '筛选',
  extract: '解压',
  extractAll: '全部解压',
  name: '名称',
  size: '大小',
  packed: '压缩后大小',
  modified: '修改时间',
  empty: '此压缩包为空。',
  noMatch: '没有匹配的条目。',
  tooLarge: '太大，无法解压',
  extracting: '正在解压，已完成{done}/{total}…',
  extracted: '{count, plural, other {已解压#个文件。}}',
  encrypted: '此压缩包已加密，无法打开。',
  rar: '不支持RAR压缩包。',
  unknown: '此文件不是GladOffice可读取的压缩包。',
  corrupt: '压缩包已损坏，无法读取。',
  method: '此条目的压缩方式GladOffice无法解压。',
  tooLargeEntry: '此条目太大，无法解压。',
  tooLargeArchive: '此压缩包太大，无法打开。',
  skipped:
    '{count, plural, one {# entry could not be unpacked and was left out:} other {# entries could not be unpacked and were left out:}} {names}',
} satisfies Record<keyof typeof en, string>
