// SPDX-License-Identifier: Apache-2.0
// The ways from a website to the content manager, for one that was not made here
// (docs/spec/editors/website-app.md, Connect a website…).
import { platform } from '@gladoffice/platform'
import { resolveKind } from '../export/html/kind'
import { editor } from '../store/editorStore.svelte'

/** a website, where Publish… is offered too */
export const offersConnectSite = () =>
  resolveKind(editor.doc) === 'site' && platform.app !== 'mobile'

const ROUTE = '#/content'
/** the window's own address, for a link with `target="_top"`: the document stays open */
export const connectSiteHref = () => `${parent.location.href.split('#')[0]}${ROUTE}`
export const connectSite = () => {
  parent.location.hash = ROUTE
}
