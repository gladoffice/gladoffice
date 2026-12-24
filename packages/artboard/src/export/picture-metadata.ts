// SPDX-License-Identifier: Apache-2.0
// The pictures of an export without what the camera wrote in them; the person's own document
// keeps it (docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports).

/** Cut the metadata of every picture the document holds as a data URL, in place. */
export async function stripPictures(doc: object): Promise<void> {
  const { stripPictureUrl } = await import('@gladoffice/ooxml-repair/picture')
  const done = new Map<string, string>()
  const visit = (node: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(node)) {
      if (value && typeof value === 'object') visit(value as Record<string, unknown>)
      if (typeof value !== 'string' || !value.startsWith('data:')) continue
      if (!done.has(value)) done.set(value, stripPictureUrl(value))
      node[key] = done.get(value)
    }
  }
  visit(doc as Record<string, unknown>)
}
