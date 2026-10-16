// SPDX-License-Identifier: Apache-2.0
/** Form field authoring through the form commands (docs/spec/pdf-agent.md). */
import { formActions } from '@/app/forms/formActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import {
  FIELD,
  FIELD_FLAG,
  readFields,
  type FieldPatch,
  type FieldSpec,
} from '@/engine/pdfium/forms';
import type { Rect } from '@/engine/pdfium/links';
import { edited, opTool, pageIndex, schema, validRect, type PdfOpDefinition } from './ops';
import { PdfAgentFailure } from './page-executor';

const TYPES = {
  text: FIELD.TEXTFIELD,
  checkbox: FIELD.CHECKBOX,
  radio: FIELD.RADIOBUTTON,
  dropdown: FIELD.COMBOBOX,
  list: FIELD.LISTBOX,
  signature: FIELD.SIGNATURE,
} as const;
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
};

function doc() {
  const current = useDocumentStore.getState().doc;
  if (!current || current.isDisposed) throw new PdfAgentFailure('stale', 'The PDF is unavailable.');
  return current;
}

/** `flags` with the boolean properties of `input` applied. */
function withFlags(flags: number, input: Record<string, unknown>, type: number): number {
  const bits: [string, number][] = [
    ['required', FIELD_FLAG.REQUIRED],
    ['readOnly', FIELD_FLAG.READONLY],
    ['multiline', FIELD_FLAG.MULTILINE],
  ];
  for (const [key, bit] of bits) {
    if (input[key] === undefined) continue;
    if (key === 'multiline' && type !== FIELD.TEXTFIELD)
      throw new PdfAgentFailure('invalid', 'Only text fields can be multiline.');
    flags = input[key] ? flags | bit : flags & ~bit;
  }
  return flags;
}

/** The field at (`page`, `fieldIndex`) when its name is `name`. */
function target(input: Record<string, unknown>, pageCount: number) {
  const index = pageIndex(input.page, pageCount);
  const field = readFields(doc(), index).find((item) => item.index === input.fieldIndex);
  if (!field || field.name !== input.name)
    throw new PdfAgentFailure('invalid', 'No field has that page, fieldIndex and name.');
  return { index, field };
}

export const PDF_FORM_FIELD_OPS: readonly PdfOpDefinition[] = [
  {
    tool: opTool(
      'pdf_field_create',
      'Create a form field in a rectangle of native PDF points. Radio buttons with the same name form one group; each needs its own exportValue. A signature field is an empty field for signing later; it is never signed.',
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
          description: '0 sizes automatically.',
        },
        maxLength: { type: 'integer', minimum: 1, maximum: 10000 },
        ...flagProperties,
      },
      [
        'name',
        'tooltip',
        'options',
        'value',
        'exportValue',
        'fontSize',
        'maxLength',
        'required',
        'readOnly',
        'multiline',
      ],
    ),
    needs: ['modify', 'annotate'],
    effect: 'source-edit',
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const type = TYPES[input.type as keyof typeof TYPES];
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
        return edited(
          await formActions.createSignatureField(
            index,
            rect,
            input.name as string | undefined,
            context.guard,
          ),
          'Created the signature field.',
        );
      }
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
      return edited(
        await formActions.create(index, spec, context.guard),
        'Created the form field.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_field_update',
      'Change an existing form field found by page, fieldIndex and current name: rename it, set its tooltip, choices, flags, rectangle, font size or length limit. Values are filled with pdf_fields_set.',
      {
        page: schema.page,
        fieldIndex,
        name,
        newName: name,
        tooltip: { type: 'string', maxLength: 512 },
        options,
        rect: schema.rect,
        fontSize: { type: 'number', minimum: 0, maximum: 144 },
        maxLength: { type: 'integer', minimum: 1, maximum: 10000 },
        ...flagProperties,
      },
      [
        'newName',
        'tooltip',
        'options',
        'rect',
        'fontSize',
        'maxLength',
        'required',
        'readOnly',
        'multiline',
      ],
    ),
    needs: ['modify', 'annotate'],
    effect: 'source-edit',
    async execute(input, context) {
      const { index, field } = target(input, context.pageCount);
      if (Object.keys(input).length === 3)
        throw new PdfAgentFailure('invalid', 'Name at least one property to change.');
      if (input.options && field.type !== FIELD.COMBOBOX && field.type !== FIELD.LISTBOX)
        throw new PdfAgentFailure('invalid', 'Only dropdown and list fields have choices.');
      if (input.maxLength !== undefined && field.type !== FIELD.TEXTFIELD)
        throw new PdfAgentFailure('invalid', 'Only text fields have a length limit.');
      const flags = withFlags(field.flags, input, field.type);
      const patch: FieldPatch = {
        ...(input.newName ? { name: input.newName as string } : {}),
        ...(input.tooltip !== undefined ? { alternateName: input.tooltip as string } : {}),
        ...(input.options ? { options: [...(input.options as string[])] } : {}),
        ...(input.rect ? { rect: validRect(input.rect as Rect) } : {}),
        ...(input.fontSize !== undefined ? { fontSize: input.fontSize as number } : {}),
        ...(input.maxLength !== undefined ? { maxLen: input.maxLength as number } : {}),
        ...(flags !== field.flags ? { flags } : {}),
      };
      return edited(
        await formActions.update(index, field.index, patch, context.guard),
        'Updated the form field.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_field_delete',
      'Delete one form field widget found by page, fieldIndex and name.',
      { page: schema.page, fieldIndex, name },
    ),
    needs: ['modify', 'annotate'],
    effect: 'source-edit',
    async execute(input, context) {
      const { index, field } = target(input, context.pageCount);
      return edited(
        await formActions.remove(index, field.index, context.guard),
        'Deleted the form field.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_fields_reset',
      'Clear every form field (text empty, boxes unchecked), like the Reset form command.',
      {},
    ),
    needs: ['fillForms'],
    effect: 'source-edit',
    async execute(_input, context) {
      return edited(await formActions.reset(context.guard), 'Reset the form.');
    },
  },
  {
    tool: opTool(
      'pdf_fields_flatten',
      'Flatten the form like the Flatten command: fields and all other annotations become fixed page content and can no longer be edited.',
      {},
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(_input, context) {
      return edited(await formActions.flatten(context.guard), 'Flattened the form.');
    },
  },
];
