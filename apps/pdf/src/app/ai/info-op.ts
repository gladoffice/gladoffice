// SPDX-License-Identifier: Apache-2.0
/**
 * `pdf_metadata_set`: the shared Info op under the PDF name (docs/spec/document-info.md,
 * Agents; docs/spec/pdf-agent.md, Info), the same for the in-app agent and the command line.
 */
import type { AgentToolDef } from '@gladoffice/platform';
import { infoOpError, infoOpSchema, type InfoOpOptions } from '@gladoffice/gladformat/metadata-op';
import { PDF_INFO_FIELDS, type PdfInfo } from '../../engine/pdfium/info';

export const PDF_INFO_OP = 'pdf_metadata_set';

const OPTIONS: InfoOpOptions = {
  name: PDF_INFO_OP,
  fields: PDF_INFO_FIELDS,
  extra: ['creator'],
  elsewhere: (field) =>
    ['license', 'licenseText', 'source'].includes(field)
      ? "a PDF's Info cannot hold it (no XMP is written)"
      : undefined,
};

/** The tool: the op's fields without `op`. */
export const PDF_INFO_TOOL: AgentToolDef = (() => {
  const { properties, ...schema } = infoOpSchema(OPTIONS);
  const { op: _op, ...fields } = properties!;
  // within the manifest's byte budget: the description says what the fields' own would, and
  // the patterns and limits are checked by infoOpError
  const bare = JSON.parse(JSON.stringify(fields), (key, value) =>
    ['description', 'pattern', 'maxLength', 'maxItems'].includes(key) ? undefined : value,
  ) as typeof fields;
  return {
    name: PDF_INFO_OP,
    description:
      'Set the Info as File › Properties: the fields given are set, "" or [] removes one. authors {name}: Author; description: Subject; language: BCP 47 tags, the first as /Lang.',
    inputSchema: { ...schema, properties: bare, required: [], additionalProperties: false },
  };
})();

/** The fields a pdf_metadata_set input sets, or why it is refused. */
export function pdfInfoPatch(input: Record<string, unknown>): PdfInfo | string {
  const error = infoOpError({ ...input, op: PDF_INFO_OP }, OPTIONS);
  if (error) return error;
  if (!Object.keys(input).length) return `${PDF_INFO_OP}: give at least one field`;
  return { ...input } as PdfInfo;
}
