import { useTranslation } from 'react-i18next';
import { FIELD, FIELD_FLAG } from '@/engine/pdfium/forms';
import { useDocumentStore } from '@/app/stores/documentStore';
import { formActions, pageFields, useFormStore } from '@/app/forms/formActions';
import { hexToRgb, rgbToHex } from '@/app/annotations/annotationActions';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-2 py-1 text-[12px]">
      <span className="text-slate-500">{label}</span>
      {children}
    </label>
  );
}

const input = 'h-6 w-32 rounded border border-slate-300 px-1 text-[12px]';

/** Properties of the selected form field (Forms tab). */
export function FieldProperties() {
  const { t } = useTranslation();
  const selected = useFormStore((s) => s.selected);
  const doc = useDocumentStore((s) => s.doc);
  const revision = useDocumentStore((s) => (selected ? s.pageRevisions[selected.pageIndex] : 0));
  if (!selected || !doc) return null;
  const f = pageFields(doc, selected.pageIndex, revision ?? 0).find(
    (x) => x.index === selected.index && x.name === selected.name,
  );
  if (!f) return null;
  const update = (patch: Parameters<typeof formActions.update>[2]) =>
    void formActions.update(selected.pageIndex, f.index, patch);
  const flag = (bit: number, on: boolean) => update({ flags: on ? f.flags | bit : f.flags & ~bit });
  const isText = f.type === FIELD.TEXTFIELD;
  const isChoice = f.type === FIELD.COMBOBOX || f.type === FIELD.LISTBOX;
  const typeLabel = {
    1: 'button',
    2: 'checkbox',
    3: 'radio',
    4: 'combo',
    5: 'list',
    6: 'textField',
    7: 'signatureField',
    0: 'textField',
  }[f.type];
  return (
    <div className="px-3 py-2" data-testid="field-properties">
      <div className="mb-1 text-[11px] uppercase tracking-wide text-slate-500">
        {t(`ribbon.forms.${typeLabel}`)}
      </div>
      <Row label={t('forms.name')}>
        <input
          className={input}
          defaultValue={f.name}
          key={`n${f.name}`}
          data-testid="field-name"
          onBlur={(e) =>
            e.target.value.trim() &&
            e.target.value !== f.name &&
            update({ name: e.target.value.trim() })
          }
        />
      </Row>
      <Row label={t('forms.tooltip')}>
        <input
          className={input}
          defaultValue={f.alternateName}
          key={`t${f.name}${f.alternateName}`}
          onBlur={(e) =>
            e.target.value !== f.alternateName && update({ alternateName: e.target.value })
          }
        />
      </Row>
      {(isText || isChoice) && (
        <Row label={t('forms.value')}>
          <input
            className={input}
            defaultValue={f.value}
            key={`v${f.name}${f.value}`}
            onBlur={(e) =>
              e.target.value !== f.value &&
              void formActions.setValue(selected.pageIndex, f.index, e.target.value)
            }
          />
        </Row>
      )}
      {isChoice && (
        <div className="py-1 text-[12px]">
          <div className="text-slate-500">{t('forms.options')}</div>
          <textarea
            className="mt-1 h-20 w-full rounded border border-slate-300 p-1 text-[12px]"
            defaultValue={f.options?.map((o) => o.label).join('\n')}
            key={`o${f.name}${f.options?.length}`}
            onBlur={(e) => {
              const options = e.target.value
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean);
              if (options.join('\n') !== (f.options ?? []).map((o) => o.label).join('\n'))
                update({ options });
            }}
          />
        </div>
      )}
      {(f.type === FIELD.CHECKBOX || f.type === FIELD.RADIOBUTTON) && (
        <Row label={t('forms.exportValue')}>{f.exportValue || 'Yes'}</Row>
      )}
      <div className="mt-1 flex flex-col gap-1 text-[12px]">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={f.readOnly}
            onChange={(e) => flag(FIELD_FLAG.READONLY, e.target.checked)}
          />{' '}
          {t('forms.readOnly')}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={f.required}
            onChange={(e) => flag(FIELD_FLAG.REQUIRED, e.target.checked)}
          />{' '}
          {t('forms.required')}
        </label>
        {isText && (
          <>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={(f.flags & FIELD_FLAG.MULTILINE) !== 0}
                onChange={(e) => flag(FIELD_FLAG.MULTILINE, e.target.checked)}
              />{' '}
              {t('forms.multiline')}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={(f.flags & FIELD_FLAG.PASSWORD) !== 0}
                onChange={(e) => flag(FIELD_FLAG.PASSWORD, e.target.checked)}
              />{' '}
              {t('forms.password')}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={(f.flags & FIELD_FLAG.COMB) !== 0}
                onChange={(e) => flag(FIELD_FLAG.COMB, e.target.checked)}
              />{' '}
              {t('forms.comb')}
            </label>
          </>
        )}
        {f.type === FIELD.LISTBOX && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={(f.flags & FIELD_FLAG.MULTISELECT) !== 0}
              onChange={(e) => flag(FIELD_FLAG.MULTISELECT, e.target.checked)}
            />{' '}
            {t('forms.multiselect')}
          </label>
        )}
        {f.type === FIELD.COMBOBOX && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={(f.flags & FIELD_FLAG.EDIT) !== 0}
              onChange={(e) => flag(FIELD_FLAG.EDIT, e.target.checked)}
            />{' '}
            {t('forms.editable')}
          </label>
        )}
      </div>
      {isText && (
        <Row label={t('forms.maxLen')}>
          <input
            type="number"
            min={0}
            className="h-6 w-16 rounded border border-slate-300 px-1 text-right text-[12px]"
            defaultValue={f.maxLen ?? 0}
            key={`m${f.name}${f.maxLen}`}
            onBlur={(e) =>
              Number(e.target.value) !== (f.maxLen ?? 0) &&
              update({ maxLen: Number(e.target.value) })
            }
          />
        </Row>
      )}
      {(isText || isChoice) && (
        <>
          <Row label={t('dialogs.text.size')}>
            <input
              type="number"
              min={0}
              max={72}
              className="h-6 w-16 rounded border border-slate-300 px-1 text-right text-[12px]"
              defaultValue={f.fontSize ?? 0}
              key={`s${f.name}${f.fontSize}`}
              onBlur={(e) =>
                Number(e.target.value) !== (f.fontSize ?? 0) &&
                update({ fontSize: Number(e.target.value) })
              }
            />
          </Row>
          <Row label={t('dialogs.text.color')}>
            <input
              type="color"
              value={rgbToHex(f.textColor ?? null) ?? '#000000'}
              onChange={(e) => update({ textColor: hexToRgb(e.target.value) })}
              className="h-6 w-10"
            />
          </Row>
        </>
      )}
      <Row label={t('forms.border')}>
        <span className="flex items-center gap-1">
          <input
            type="color"
            value={rgbToHex(f.borderColor) ?? '#000000'}
            onChange={(e) => update({ borderColor: hexToRgb(e.target.value) })}
            className="h-6 w-10"
          />
          {f.borderColor && (
            <button
              type="button"
              className="text-[11px] text-slate-500 hover:underline"
              onClick={() => update({ borderColor: null })}
            >
              {t('forms.none')}
            </button>
          )}
        </span>
      </Row>
      <Row label={t('forms.background')}>
        <span className="flex items-center gap-1">
          <input
            type="color"
            value={rgbToHex(f.backgroundColor) ?? '#ffffff'}
            onChange={(e) => update({ backgroundColor: hexToRgb(e.target.value) })}
            className="h-6 w-10"
          />
          {f.backgroundColor && (
            <button
              type="button"
              className="text-[11px] text-slate-500 hover:underline"
              onClick={() => update({ backgroundColor: null })}
            >
              {t('forms.none')}
            </button>
          )}
        </span>
      </Row>
      <button
        type="button"
        className="mt-2 text-[12px] text-red-600 hover:underline"
        data-testid="field-delete"
        onClick={() => void formActions.remove(selected.pageIndex, f.index)}
      >
        {t('forms.delete')}
      </button>
    </div>
  );
}
