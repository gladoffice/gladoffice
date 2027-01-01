// SPDX-License-Identifier: Apache-2.0
// The build's folders (@gladoffice/cutout/folder), defined by the web app's Vite config.
interface ImportMetaEnv {
  readonly [key: `GLADOFFICE_${string}`]: string | undefined
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
