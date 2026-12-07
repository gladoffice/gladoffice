// SPDX-License-Identifier: Apache-2.0
/**
 * `pdf_metadata_set`: the shared Info op under the PDF name (docs/spec/document-info.md,
 * Agents; docs/spec/pdf-agent.md, Info), the same for the in-app agent and the command line.
 */
import type { AgentToolDef } from '@gladoffice/platform';
import type { JsonSchema } from '@gladoffice/platform/op-catalog';
import { infoOpError, infoOpSchema, type InfoOpOptions } from '@gladoffice/gladformat/metadata-op';
import { PDF_INFO_FIELDS, type PdfInfo } from '../../engine/pdfium/info';
import { opTool } from './op-schema';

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

// what infoOpError checks itself: limits, patterns and unknown keys; `required` stays, so an
// author's name reads as required in the shared Info op's catalog line
const ANNOTATIONS = new Set([
  'description',
  'pattern',
  'maxLength',
  'maxItems',
  'minLength',
  'additionalProperties',
]);

/** A field's schema without its annotations, in its nested items and properties too. */
function withoutAnnotations(schema: JsonSchema): JsonSchema {
  const out: JsonSchema = {};
  for (const [key, value] of Object.entries(schema)) {
    if (ANNOTATIONS.has(key)) continue;
    out[key] =
      key === 'items'
        ? withoutAnnotations(value as JsonSchema)
        : key === 'properties'
          ? Object.fromEntries(
              Object.entries(value as Record<string, JsonSchema>).map(([name, field]) => [
                name,
                withoutAnnotations(field),
              ]),
            )
          : value;
  }
  return out;
}

/** The tool: the op's fields without `op`. */
export const PDF_INFO_TOOL: AgentToolDef = (() => {
  const { properties } = infoOpSchema(OPTIONS);
  const { op: _op, ...fields } = properties!;
  // within the manifest's byte budget: the description says what the fields' own would, and
  // the patterns, limits and unknown fields are checked by infoOpError; annotations go,
  // property names and types stay
  const bare = Object.fromEntries(
    Object.entries(fields).map(([name, schema]) => [name, withoutAnnotations(schema)]),
  ) as typeof fields;
  return {
    name: PDF_INFO_OP,
    description:
      'Info; "" or [] clears. authors {name}=Author, description=Subject, language=BCP 47 (first: /Lang).',
    inputSchema: { type: 'object', properties: bare },
  };
})();

/** Remove metadata (Protect > Remove metadata): the Info but Producer (clearMetadata). */
export const PDF_METADATA_REMOVE_TOOL = opTool(
  'pdf_metadata_remove',
  'Remove the document information metadata, like Remove metadata. That is title, author, subject, keywords, creator, dates and custom entries.',
  {},
);

/** The fields a pdf_metadata_set input sets, or why it is refused. */
export function pdfInfoPatch(input: Record<string, unknown>): PdfInfo | string {
  const error = infoOpError({ ...input, op: PDF_INFO_OP }, OPTIONS);
  if (error) return error;
  if (!Object.keys(input).length) return `${PDF_INFO_OP}: give at least one field`;
  return { ...input } as PdfInfo;
}
