// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { TESSDATA_FOLDER, TESSDATA_SHA256 } from '@gladoffice/ocr/tessdata';
import { OCR_LANGUAGE_CODES } from '@gladoffice/i18n/ocr-languages';
import { tessdataFolder } from '../../vite.gladoffice';

it('the pinned language data hashes match the shipped files', () => {
  const dir = join(__dirname, '..', '..', 'assets', 'tessdata');
  const shipped = Object.fromEntries(
    readdirSync(dir)
      .filter((file) => file.endsWith('.traineddata.gz'))
      .map((file) => [
        file.replace('.traineddata.gz', ''),
        createHash('sha256')
          .update(readFileSync(join(dir, file)))
          .digest('hex'),
      ]),
  );
  expect(TESSDATA_SHA256).toEqual(shipped);
  expect(TESSDATA_FOLDER).toBe(tessdataFolder());
  expect(Object.keys(TESSDATA_SHA256).sort()).toEqual([...OCR_LANGUAGE_CODES].sort());
});
