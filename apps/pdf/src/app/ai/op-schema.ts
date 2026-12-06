// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF agent's tool schemas and their check, without the editor: the in-app executors
 * and the headless ops of the command line (src/headless) share them
 * (docs/spec/pdf-agent.md, Command line and MCP).
 */
import type { AgentToolDef } from '@gladoffice/platform';
import { unknownFieldMessage } from '@gladoffice/platform/op-catalog';

export type Schema = Record<string, unknown>;

/** A tool whose input is an object of `properties`; `optional` names those not required. */
export function opTool(
  name: string,
  description: string,
  properties: Record<string, Schema>,
  optional: string[] = [],
): AgentToolDef {
  return {
    name,
    description,
    inputSchema: {
      type: 'object',
      properties,
      required: Object.keys(properties).filter((key) => !optional.includes(key)),
      additionalProperties: false,
    },
  };
}

export const schema = {
  page: { type: 'integer', minimum: 1, description: 'One-based page number.' },
  pages: (maxItems = 100) => ({
    type: 'array',
    items: { type: 'integer', minimum: 1, description: '1-based page number' },
    minItems: 1,
    maxItems,
    uniqueItems: true,
    description: 'One-based page numbers.',
  }),
  rect: {
    type: 'object',
    description:
      'A rectangle in native PDF points (origin bottom-left, as pdf_pages_list reports).',
    properties: Object.fromEntries(
      ['left', 'bottom', 'right', 'top'].map((key) => [
        key,
        { type: 'number', minimum: -14400, maximum: 14400, description: 'PDF points' },
      ]),
    ),
    required: ['left', 'bottom', 'right', 'top'],
    additionalProperties: false,
  },
  color: {
    type: 'string',
    pattern: '^#[0-9a-fA-F]{6}$',
    description: 'A #rrggbb colour.',
  },
  text: (maxLength = 4096) => ({ type: 'string', minLength: 1, maxLength }),
  attachment: {
    type: 'integer',
    minimum: 0,
    maximum: 63,
    description: "Zero-based index in this Send's attachment list.",
  },
};

export const PDF_WATERMARK_TOOL = opTool(
  'pdf_watermark_add',
  'Add a text watermark to explicit one-based pages.',
  {
    pages: schema.pages(),
    text: schema.text(),
    opacity: { type: 'number', minimum: 0, maximum: 1, description: '0 to 1 fraction.' },
    rotation: { type: 'number', minimum: -360, maximum: 360, description: 'Degrees.' },
  },
);

/** a string's length in code points (UTF-16 surrogate pairs count once) */
const codePoints = (value: string): number => {
  let count = 0;
  for (const _ of value) count++;
  return count;
};

/** Check `value` against the subset of JSON Schema the PDF catalog uses. */
export function schemaProblem(value: unknown, rule: Schema, path = ''): string | null {
  const at = path || 'the input';
  if (Array.isArray(rule.anyOf)) {
    const variants = rule.anyOf as Schema[];
    const kind = Array.isArray(value) ? 'array' : typeof value;
    // the problem of the variant of the value's own kind, else the kinds allowed
    const own = variants.find((variant) => variant.type === kind);
    if (own) return schemaProblem(value, own, path);
    return `${at} must be ${variants.map((variant) => String(variant.type)).join(' or ')}`;
  }
  switch (rule.type) {
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value))
        return `${at} must be an object`;
      const properties = (rule.properties ?? {}) as Record<string, Schema>;
      const record = value as Record<string, unknown>;
      for (const key of Object.keys(record))
        if (!Object.hasOwn(properties, key))
          return unknownFieldMessage(key, Object.keys(properties), path);
      for (const key of (rule.required ?? []) as string[])
        if (!Object.hasOwn(record, key)) return `${at} needs ${key}`;
      if (typeof rule.minProperties === 'number' && Object.keys(record).length < rule.minProperties)
        return `${at} needs at least ${rule.minProperties} properties`;
      for (const [key, item] of Object.entries(record)) {
        const problem = schemaProblem(item, properties[key]!, path ? `${path}.${key}` : key);
        if (problem) return problem;
      }
      return null;
    }
    case 'array': {
      if (!Array.isArray(value)) return `${at} must be a list`;
      if (typeof rule.minItems === 'number' && value.length < rule.minItems)
        return `${at} needs at least ${rule.minItems} items`;
      if (typeof rule.maxItems === 'number' && value.length > rule.maxItems)
        return `${at} takes at most ${rule.maxItems} items`;
      if (
        rule.uniqueItems &&
        new Set(value.map((item) => JSON.stringify(item))).size !== value.length
      )
        return `${at} has repeated items`;
      for (const [index, item] of value.entries()) {
        const problem = schemaProblem(item, rule.items as Schema, `${at}[${index}]`);
        if (problem) return problem;
      }
      return null;
    }
    case 'string':
      if (typeof value !== 'string') return `${at} must be text`;
      // lengths in characters (code points), as JSON Schema counts them; an emoji is one
      // (review r8)
      if (typeof rule.minLength === 'number' && codePoints(value) < rule.minLength)
        return `${at} is too short`;
      if (typeof rule.maxLength === 'number' && codePoints(value) > rule.maxLength)
        return `${at} is too long`;
      if (Array.isArray(rule.enum) && !rule.enum.includes(value))
        return `${at} must be one of ${rule.enum.join(', ')}`;
      if (typeof rule.pattern === 'string' && !new RegExp(rule.pattern).test(value))
        return `${at} has an invalid format`;
      return null;
    case 'boolean':
      return typeof value === 'boolean' ? null : `${at} must be true or false`;
    case 'integer':
    case 'number':
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (rule.type === 'integer' && !Number.isSafeInteger(value))
      )
        return `${at} must be ${rule.type === 'integer' ? 'a whole number' : 'a number'}`;
      if (typeof rule.minimum === 'number' && value < rule.minimum)
        return `${at} must be at least ${rule.minimum}`;
      if (typeof rule.maximum === 'number' && value > rule.maximum)
        return `${at} must be at most ${rule.maximum}`;
      return null;
    default:
      return `${at} has an unsupported schema`;
  }
}
