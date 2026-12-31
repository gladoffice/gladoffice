// SPDX-License-Identifier: Apache-2.0
/**
 * Form field authoring (docs/spec/pdf-agent.md): the tools, their checks and the edit each
 * makes, shared by the in-app executors (form-field-executor.ts) and the headless ops
 * (src/headless/edit-ops.ts).
 */
import {
  FIELD,
  FIELD_FLAG,
  freeName,
  readFields,
  renamedTo,
  type FieldPatch,
  type FieldSpec,
} from '../../engine/pdfium/forms';
import { isPdfError } from '../../engine/errors';
import type { PdfDocument } from '../../engine/pdfium/document';
import type { Rect } from '../../engine/pdfium/links';
import { PdfAgentFailure } from './agent-failure';
import { hexColor, opTool, pageIndex, schema, validRect, type SharedPdfOp } from './ops';
import { FIELD_TYPES, overLimit } from './form-fill';

const TYPES = FIELD_TYPES;
const name = { type: 'string', minLength: 1, maxLength: 256 };
const options = {
  type: 'array',
  items: { type: 'string', minLength: 1, maxLength: 512 },
  minItems: 1,
  maxItems: 100,
  uniqueItems: true,
  description: 'Choices of a dropdown or list field.',
};
const fieldIndex = {
  type: 'integer',
  minimum: 0,
  description: 'Zero-based fieldIndex from pdf_fields_list.',
};
const flagProperties = {
  required: { type: 'boolean' },
  readOnly: { type: 'boolean' },
  multiline: { type: 'boolean', description: 'Text fields only.' },
  password: { type: 'boolean', description: 'Text fields only: the text shows as dots.' },
  comb: {
    type: 'boolean',
    description: 'Text fields only: one character per box, as many boxes as maxLength.',
  },
  multiSelect: { type: 'boolean', description: 'List fields only.' },
  editable: { type: 'boolean', description: 'Dropdowns only: the user may type a value.' },
};
/** The field type each flag property suits, as the field properties panel offers them. */
const FLAG_BITS: [string, number, number | null][] = [
  ['required', FIELD_FLAG.REQUIRED, null],
  ['readOnly', FIELD_FLAG.READONLY, null],
  ['multiline', FIELD_FLAG.MULTILINE, FIELD.TEXTFIELD],
  ['password', FIELD_FLAG.PASSWORD, FIELD.TEXTFIELD],
  ['comb', FIELD_FLAG.COMB, FIELD.TEXTFIELD],
  ['multiSelect', FIELD_FLAG.MULTISELECT, FIELD.LISTBOX],
  ['editable', FIELD_FLAG.EDIT, FIELD.COMBOBOX],
];
const colorOrNone = {
  type: 'string',
  pattern: '^(#[0-9a-fA-F]{6}|none)$',
  description: 'A #rrggbb colour, or none to remove it.',
};
const FLAG_KEYS = Object.keys(flagProperties);

/** `flags` with the boolean properties of `input` applied. */
function withFlags(flags: number, input: Record<string, unknown>, type: number): number {
  for (const [key, bit, suits] of FLAG_BITS) {
    if (input[key] === undefined) continue;
    if (suits !== null && type !== suits)
      throw new PdfAgentFailure('invalid', `This kind of field has no ${key} property.`);
    flags = input[key] ? flags | bit : flags & ~bit;
  }
  return flags;
}

const colorPatch = (value: unknown) =>
  value === undefined ? undefined : value === 'none' ? null : hexColor(value as string);

/** The field at (`page`, `fieldIndex`) when its name is `name`. */
function target(input: Record<string, unknown>, doc: PdfDocument, pageCount: number) {
  const index = pageIndex(input.page, pageCount);
  const field = readFields(doc, index).find((item) => item.index === input.fieldIndex);
  if (!field || field.name !== input.name)
    throw new PdfAgentFailure('invalid', 'No field has that page, fieldIndex and name.');
  return { index, field };
}

/** In the app the engine's own refusal is a dialog, which the assistant does not see. */
function checkName(check: () => unknown): void {
  try {
    check();
  } catch (error) {
    if (!isPdfError(error, 'NAME_TAKEN') && !isPdfError(error, 'NAME_DOT')) throw error;
    throw new PdfAgentFailure('invalid', `${error.message}.`);
  }
}

export type FieldEdit =
  | { kind: 'create'; pageIndex: number; spec: FieldSpec }
  | { kind: 'signature'; pageIndex: number; rect: Rect; name?: string }
  | { kind: 'update'; pageIndex: number; index: number; patch: FieldPatch }
  | { kind: 'remove'; pageIndex: number; index: number };

export const PDF_FIELD_EDIT_OPS: readonly SharedPdfOp<FieldEdit>[] = [
  {
    tool: opTool(
      'pdf_field_create',
      'Create a form field. Its rect is in native PDF points. Radio buttons with the same name form one group; each needs its own exportValue. A signature field is an empty field for signing later; it is never signed.',
      {
        page: schema.page,
        type: { type: 'string', enum: Object.keys(TYPES) },
        rect: schema.rect,
        name,
        tooltip: { type: 'string', maxLength: 512 },
        options,
        value: { type: 'string', maxLength: 4096, description: 'Initial value of a text field.' },
        exportValue: { ...name, description: 'On value of a checkbox or radio button.' },
        fontSize: {
          type: 'number',
          minimum: 0,
          maximum: 144,
          description: 'Text size in points; 0 sizes automatically.',
        },
        maxLength: {
          type: 'integer',
          minimum: 1,
          maximum: 10000,
          description: 'Most characters a text field takes.',
        },
        ...flagProperties,
      },
      ['name', 'tooltip', 'options', 'value', 'exportValue', 'fontSize', 'maxLength', ...FLAG_KEYS],
    ),
    needs: ['modify', 'annotate'],
    prepare(input, { doc, pageCount }) {
      const index = pageIndex(input.page, pageCount);
      const type = TYPES[input.type as keyof typeof TYPES];
      const given = (input.name as string | undefined)?.trim();
      if (given) checkName(() => freeName(doc, given, type));
      const rect = validRect(input.rect as Rect);
      const choice = type === FIELD.COMBOBOX || type === FIELD.LISTBOX;
      const toggle = type === FIELD.CHECKBOX || type === FIELD.RADIOBUTTON;
      if (
        (input.options && !choice) ||
        (input.exportValue && !toggle) ||
        ((input.value !== undefined || input.maxLength !== undefined) && type !== FIELD.TEXTFIELD)
      )
        throw new PdfAgentFailure(
          'invalid',
          'options suit dropdown and list fields, exportValue checkboxes and radio buttons, value and maxLength text fields.',
        );
      if (type === FIELD.SIGNATURE) {
        if (Object.keys(input).some((key) => !['page', 'type', 'rect', 'name'].includes(key)))
          throw new PdfAgentFailure('invalid', 'A signature field takes page, rect and name only.');
        return {
          edit: {
            kind: 'signature',
            pageIndex: index,
            rect,
            ...(input.name ? { name: input.name as string } : {}),
          },
          done: 'Created the signature field.',
        };
      }
      if ((input.value as string)?.length > (input.maxLength as number))
        throw new PdfAgentFailure('invalid', overLimit(input.maxLength as number));
      const flags = withFlags(0, input, type);
      const spec: FieldSpec = {
        type,
        rect,
        ...(input.name ? { name: input.name as string } : {}),
        ...(input.tooltip ? { alternateName: input.tooltip as string } : {}),
        ...(choice ? { options: [...((input.options as string[]) ?? ['Option 1'])] } : {}),
        ...(input.value !== undefined ? { value: input.value as string } : {}),
        ...(input.exportValue ? { exportValue: input.exportValue as string } : {}),
        ...(input.fontSize !== undefined ? { fontSize: input.fontSize as number } : {}),
        ...(input.maxLength !== undefined ? { maxLen: input.maxLength as number } : {}),
        ...(flags ? { flags } : {}),
      };
      return { edit: { kind: 'create', pageIndex: index, spec }, done: 'Created the form field.' };
    },
  },
  {
    tool: opTool(
      'pdf_field_update',
      'Change an existing form field. Find it by page, fieldIndex and current name; as its properties panel does, rename it, set its tooltip, choices, flags, rectangle, font size, length limit, text colour, border or background colour. Values are filled with pdf_fields_set.',
      {
        page: schema.page,
        fieldIndex,
        name,
        newName: name,
        tooltip: { type: 'string', maxLength: 512 },
        options,
        rect: schema.rect,
        fontSize: {
          type: 'number',
          minimum: 0,
          maximum: 144,
          description: 'Text size in points; 0 sizes automatically.',
        },
        maxLength: {
          type: 'integer',
          minimum: 1,
          maximum: 10000,
          description: 'Most characters a text field takes.',
        },
        textColor: schema.color,
        borderColor: colorOrNone,
        backgroundColor: colorOrNone,
        ...flagProperties,
      },
      [
        'newName',
        'tooltip',
        'options',
        'rect',
        'fontSize',
        'maxLength',
        'textColor',
        'borderColor',
        'backgroundColor',
        ...FLAG_KEYS,
      ],
    ),
    needs: ['modify', 'annotate'],
    prepare(input, { doc, pageCount }) {
      const { index, field } = target(input, doc, pageCount);
      if (Object.keys(input).length === 3)
        throw new PdfAgentFailure('invalid', 'Name at least one property to change.');
      const { newName } = input;
      if (typeof newName === 'string' && newName.trim())
        checkName(() => renamedTo(doc, index, field.index, newName));
      if (input.options && field.type !== FIELD.COMBOBOX && field.type !== FIELD.LISTBOX)
        throw new PdfAgentFailure('invalid', 'Only dropdown and list fields have choices.');
      if (input.maxLength !== undefined && field.type !== FIELD.TEXTFIELD)
        throw new PdfAgentFailure('invalid', 'Only text fields have a length limit.');
      const flags = withFlags(field.flags, input, field.type);
      // pdf_fields_list hides only a password field's value: unmasking a filled one would show it
      if (field.flags & FIELD_FLAG.PASSWORD && !(flags & FIELD_FLAG.PASSWORD) && field.value)
        throw new PdfAgentFailure(
          'invalid',
          'This password field has a value: clear it with pdf_form_fill first.',
        );
      const patch: FieldPatch = {
        ...(input.newName ? { name: input.newName as string } : {}),
        ...(input.tooltip !== undefined ? { alternateName: input.tooltip as string } : {}),
        ...(input.options ? { options: [...(input.options as string[])] } : {}),
        ...(input.rect ? { rect: validRect(input.rect as Rect) } : {}),
        ...(input.fontSize !== undefined ? { fontSize: input.fontSize as number } : {}),
        ...(input.maxLength !== undefined ? { maxLen: input.maxLength as number } : {}),
        ...(input.textColor !== undefined
          ? { textColor: hexColor(input.textColor as string) }
          : {}),
        ...(input.borderColor !== undefined ? { borderColor: colorPatch(input.borderColor) } : {}),
        ...(input.backgroundColor !== undefined
          ? { backgroundColor: colorPatch(input.backgroundColor) }
          : {}),
        ...(flags !== field.flags ? { flags } : {}),
      };
      return {
        edit: { kind: 'update', pageIndex: index, index: field.index, patch },
        done: 'Updated the form field.',
      };
    },
  },
  {
    tool: opTool(
      'pdf_field_delete',
      'Delete a form field. One widget, found by page, fieldIndex and name.',
      { page: schema.page, fieldIndex, name },
    ),
    needs: ['modify', 'annotate'],
    prepare(input, { doc, pageCount }) {
      const { index, field } = target(input, doc, pageCount);
      return {
        edit: { kind: 'remove', pageIndex: index, index: field.index },
        done: 'Deleted the form field.',
      };
    },
  },
];
