// SPDX-License-Identifier: Apache-2.0
// A save gives every body paragraph a w14:paraId and declares w14 on the root
// (docs/spec/agent-editors.md, Docs block ids); tests about other bytes compare without them.

/** the document XML without the paragraph ids and root declarations a save adds */
export function withoutParaIds(xml: string): string {
  return xml
    .replace(/ w14:paraId="[0-9A-F]{8}"/g, '')
    .replace(' xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"', '')
    .replace(' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"', '')
    .replace(' mc:Ignorable="w14"', '')
}
