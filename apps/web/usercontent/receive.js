// SPDX-License-Identifier: Apache-2.0
// The content origin's pages (docs/spec/architecture.md, Outside content): each takes one
// message from the app that framed it and shows it. Written inline into each page by
// apps/web/config/usercontent.ts, which fills in the app's origins and what the page does.
;(function () {
  var APP = __GLADOFFICE_APP_ORIGINS__
  // the app's origins, or a local app on this scheme and host ten ports down (config/usercontent.ts)
  function fromApp(origin) {
    if (APP.indexOf(origin) >= 0) return true
    var local = location.protocol + '//' + location.hostname + ':' + (location.port - 10)
    return !!location.port && origin === local
  }
  // opened at the top of a tab: nothing to show and no one to ask
  if (parent === self) return
  var show = __GLADOFFICE_SHOW__
  addEventListener('message', function receive(event) {
    var data = event.data
    if (event.source !== parent || !fromApp(event.origin)) return
    if (!data || data.type !== 'gladoffice-content') return
    removeEventListener('message', receive)
    // the ports the app sent with it: the code page's channel (docs/spec/code-layer.md, 2)
    show(data, event.ports)
  })
  parent.postMessage({ type: 'gladoffice-content-ready' }, '*')
})()
