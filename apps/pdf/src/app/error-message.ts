// SPDX-License-Identifier: Apache-2.0
import { t } from '@/app/i18n.svelte';

/** An error whose message is already written for the user, in the UI language. */
export class UserFacingError extends Error {}

/** What an error dialog says: an engine's or browser's English message never reaches the user. */
export function errorMessage(error: unknown): string {
  if (error instanceof UserFacingError) return error.message;
  console.error(error);
  return t('dialogs.error.unexpected');
}
