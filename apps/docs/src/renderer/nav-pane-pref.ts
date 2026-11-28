// SPDX-License-Identifier: Apache-2.0
/**
 * Persisted "show the Navigation pane" toggle (View → Navigation). Its own module, apart
 * from the pane's session (`navigation-session.ts`): the document state reads it at first
 * open, and the pane's code loads only with the pane.
 */
export const SHOW_NAV_KEY = 'gladoffice.docs.showNav'
