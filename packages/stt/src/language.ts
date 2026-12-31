// SPDX-License-Identifier: Apache-2.0
// A language as a person or an op chooses it: Whisper's code, but for Chinese with its script.
export const languageRequest = (code: string): { language: string; traditional?: boolean } => {
  const script = /^zh-Han([st])$/.exec(code)?.[1]
  return script ? { language: 'zh', traditional: script === 't' } : { language: code }
}
