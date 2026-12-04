// SPDX-License-Identifier: Apache-2.0
// pdf_metadata_set's tool schema (docs/spec/pdf-agent.md, Info): every field the op takes is
// a property, so a client that checks the schema can send each of them.
import { expect, it } from 'vitest';
import { PDF_INFO_TOOL } from '@/app/ai/info-op';

it('the pdf_metadata_set schema lists every field, description included', () => {
  const schema = PDF_INFO_TOOL.inputSchema as { properties: Record<string, unknown> };
  expect(Object.keys(schema.properties)).toEqual([
    'title',
    'description',
    'keywords',
    'authors',
    'language',
    'creator',
  ]);
  const authors = schema.properties.authors as { items: { properties: object } };
  expect(Object.keys(authors.items.properties)).toEqual(['name', 'role']);
});
