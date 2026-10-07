// SPDX-License-Identifier: Apache-2.0
/** Build aliases resolve these to installed dependency files, never a network module. */
declare module '@gladoffice/wavedrom-render-any' {
  const renderAny: typeof import('wavedrom').renderAny
  export default renderAny
}
declare module '@gladoffice/wavedrom-stringify' {
  const stringify: typeof import('wavedrom').onml.stringify
  export default stringify
}
declare module 'wavedrom/skins/default.js' {
  const waveSkin: typeof import('wavedrom').waveSkin
  export default waveSkin
}
