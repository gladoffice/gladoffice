// SPDX-License-Identifier: Apache-2.0
import { t } from '@/app/i18n.svelte';
import { isPdfError, ProtectedPdfError } from '@/engine/errors';
import { CopyNotAllowedError } from '@/engine/pdfium/security';
import { FallbackFontError } from '@/engine/fonts/fallback';

/** An error whose message is already written for the user, in the UI language. */
export class UserFacingError extends Error {}

/** The user entered something the PDF cannot take, and the message says what: no program error. */
export const isInputMistake = (error: unknown): boolean =>
  (error instanceof FallbackFontError && error.reason !== 'download') ||
  isPdfError(error, 'FONT_COVERAGE') ||
  isPdfError(error, 'NAME_TAKEN') ||
  isPdfError(error, 'NAME_DOT') ||
  isPdfError(error, 'WRONG_PASSWORD');

/** What an error dialog says: an engine's or browser's English message never reaches the user. */
export function errorMessage(error: unknown): string {
  if (error instanceof UserFacingError) return error.message;
  if (error instanceof CopyNotAllowedError) return t('dialogs.error.copyNotAllowed');
  if (error instanceof ProtectedPdfError) return t('protect.alreadyEncrypted');
  if (error instanceof FallbackFontError)
    return t(
      error.reason === 'download' ? 'dialogs.error.fontDownload' : 'dialogs.error.fontCoverage',
    );
  if (isPdfError(error, 'FONT_DOWNLOAD')) return t('dialogs.error.fontDownload');
  if (isPdfError(error, 'FONT_COVERAGE')) return t('dialogs.error.fontCoverage');
  if (isPdfError(error, 'OUT_OF_MEMORY')) return t('dialogs.error.tooLarge');
  if (isPdfError(error, 'NAME_TAKEN'))
    return t('forms.nameTaken', { name: error.detail as string });
  if (isPdfError(error, 'NAME_DOT')) return t('forms.nameDot');
  if (isPdfError(error, 'OUTLINE_LIMIT')) return t('panels.bookmarkOutlineTooLarge');
  if (isPdfError(error, 'WRONG_PASSWORD')) return t('dialogs.password.wrong');
  console.error(error);
  return t('dialogs.error.unexpected');
}
