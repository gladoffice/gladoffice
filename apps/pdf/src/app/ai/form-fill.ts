// SPDX-License-Identifier: Apache-2.0
/**
 * Filling, resetting and flattening form fields (docs/spec/pdf-agent.md): the tools and the
 * rule a fill must pass, shared by the in-app executors and the headless ops (src/headless).
 */
import { FIELD, FIELD_FLAG, type FieldInput, type FormField } from '../../engine/pdfium/forms';
import { opTool } from './op-schema';

/** The field types by the name the tools give them. */
export const FIELD_TYPES = {
  text: FIELD.TEXTFIELD,
  checkbox: FIELD.CHECKBOX,
  radio: FIELD.RADIOBUTTON,
  dropdown: FIELD.COMBOBOX,
  list: FIELD.LISTBOX,
  signature: FIELD.SIGNATURE,
} as const;

export const PDF_FIELDS_SET_TOOL = opTool(
  'pdf_fields_set',
  'Fill one existing editable form field. Give its one-based page, zero-based annotation fieldIndex and exact name. Calculation and validation scripts of the form run only in the app once the user allows them; elsewhere the result warns which fields have scripts that did not run. Never signs a document. pdf_fields_list never gives a password field value.',
  {
    page: { type: 'integer', minimum: 1, description: 'One-based page number.' },
    fieldIndex: {
      type: 'integer',
      minimum: 0,
      description: 'Zero-based annotation index of the widget, as the field list gives it.',
    },
    name: { type: 'string', minLength: 1, maxLength: 512 },
    value: {
      anyOf: [
        { type: 'string', maxLength: 4096 },
        { type: 'number' },
        { type: 'boolean' },
        { type: 'array', items: { type: 'string', maxLength: 512 }, maxItems: 100 },
      ],
      description:
        'Text for text fields and dropdowns, or any number, stored as given; a text is read as typed, so "12.125" is 12125 in a field whose format has a decimal comma; true or false for a checkbox or a radio button (true on the widget of the choice); text or a list of labels for a list.',
    },
  },
);

export const PDF_FIELDS_RESET_TOOL = opTool(
  'pdf_fields_reset',
  'Clear every form field (text empty, boxes unchecked), like the Reset form command.',
  {},
);

export const PDF_FIELDS_FLATTEN_TOOL = opTool(
  'pdf_fields_flatten',
  'Flatten the form like the Flatten command: the fields become fixed page content and can no longer be edited; comments and other annotations stay as they are.',
  {},
);

export const overLimit = (limit: number) =>
  `The value is longer than the field's limit of ${limit} characters.`;

/** Why `value` cannot fill `field` (the widget found at the fill's page and index), or null. */
interface FillProblem {
  /** `missing`: no field of that name there; `forbidden`: not fillable; `invalid`: the value */
  code: 'missing' | 'forbidden' | 'invalid';
  message: string;
}

export function fieldFillProblem(
  field: FormField | undefined,
  name: string,
  value: FieldInput,
): FillProblem | null {
  if (!field || field.name !== name)
    return { code: 'missing', message: 'No form field has that page, fieldIndex and name.' };
  if (
    field.readOnly ||
    field.type === FIELD.SIGNATURE ||
    field.type === FIELD.PUSHBUTTON ||
    field.type === FIELD.UNKNOWN ||
    field.flags & FIELD_FLAG.PASSWORD
  )
    return {
      code: 'forbidden',
      message: 'The field is read-only, a signature, a button or a password field.',
    };
  const toggle = field.type === FIELD.CHECKBOX || field.type === FIELD.RADIOBUTTON;
  const validValue = toggle
    ? typeof value === 'boolean'
    : field.type === FIELD.LISTBOX
      ? typeof value === 'string' || Array.isArray(value)
      : typeof value === 'string' || typeof value === 'number';
  if (!validValue)
    return {
      code: 'invalid',
      message: toggle
        ? 'A checkbox or radio button takes true or false.'
        : field.type === FIELD.LISTBOX
          ? 'A list takes text or a list of labels.'
          : 'This field takes text.',
    };
  if (!toggle && !Array.isArray(value) && field.maxLen && String(value).length > field.maxLen)
    return { code: 'invalid', message: overLimit(field.maxLen) };
  return null;
}
