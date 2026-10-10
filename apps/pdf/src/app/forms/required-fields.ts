// SPDX-License-Identifier: Apache-2.0
import { FIELD } from '@/engine/pdfium/forms';
import { logicalFields, type LocatedField, type LogicalField } from './field-navigation';

/** Consult current committed PDF values, never an HTML draft or visual signature mark. */
export function missingRequiredFields(
  fields: readonly LocatedField[],
  signatureComplete: (field: LocatedField) => boolean = () => false,
): LogicalField[] {
  return logicalFields(fields).filter((group) => {
    if (!group.required) return false;
    return !group.widgets.some((located) => {
      const field = located.field;
      switch (field.type) {
        case FIELD.SIGNATURE:
          return signatureComplete(located);
        case FIELD.CHECKBOX:
        case FIELD.RADIOBUTTON:
          return field.checked === true;
        case FIELD.COMBOBOX:
        case FIELD.LISTBOX:
          return (
            !!field.value.trim() ||
            !!field.options?.some((option) => option.selected && option.label.trim())
          );
        default:
          return !!field.value.trim();
      }
    });
  });
}
