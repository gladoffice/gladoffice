// SPDX-License-Identifier: Apache-2.0
/** The part with the notes `ids`, for buildDocx: a mark whose note the file lacks takes no number. */
export function notesPart(kind: 'footnote' | 'endnote', ids: number[]) {
  const note = (id: number) =>
    `<w:${kind} w:id="${id}"><w:p><w:r><w:t>note ${id}</w:t></w:r></w:p></w:${kind}>`
  return {
    extraRels: `<Relationship Id="rId30" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}s" Target="${kind}s.xml"/>`,
    extraParts: [
      {
        path: `word/${kind}s.xml`,
        contentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}s+xml`,
        xml: `<w:${kind}s xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${ids.map(note).join('')}</w:${kind}s>`,
      },
    ],
  }
}
