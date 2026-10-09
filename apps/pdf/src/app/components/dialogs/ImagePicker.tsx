import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { decodeImageForEmbed, pickImageFile } from '@/engine/text/util/imagePicking';
import type { ImageSource } from '@/engine/pdfium/objects';
import { Button } from './Modal';
import { Field, TextInput } from './form';

/** Picks an image file and decodes it into an `ImageSource`. */
export function ImagePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: ImageSource | null;
  onChange: (v: ImageSource | null, name: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const pick = async () => {
    const file = await pickImageFile();
    if (!file) return;
    const { decoded, jpegBytes } = await decodeImageForEmbed(file);
    setName(file.name);
    onChange(
      { rgba: decoded.rgba, width: decoded.width, height: decoded.height, jpeg: jpegBytes },
      file.name,
    );
  };
  return (
    <Field label={label}>
      <div className="flex gap-2">
        <TextInput
          readOnly
          value={value ? `${name} (${value.width}×${value.height})` : ''}
          placeholder={t('dialogs.insert.noFile')}
        />
        <Button onClick={() => void pick()}>{t('common.browse')}</Button>
      </div>
    </Field>
  );
}
