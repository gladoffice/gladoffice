// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: '无法读取此公式。请检查LaTeX语法。',
  unknownCommand: '第{n}个字符处的命令“{name}”无法识别。',
  unknownEnvironment: '第{n}个字符处的环境“{name}”无法识别。',
  missingClose: '第{n}个字符处的“{name}”未闭合。',
  unmatchedClose: '第{n}个字符处的“{name}”没有匹配的起始符号。',
  missingArgument: '第{n}个字符处的“{name}”缺少参数。',
  missingEnd: '第{n}个字符处的环境“{name}”缺少结束命令。',
  badDelimiter: '第{n}个字符处的“{name}”不能用作括号。',
  unexpected: '第{n}个字符处不应出现“{name}”。',
} satisfies Record<keyof typeof en, string>
