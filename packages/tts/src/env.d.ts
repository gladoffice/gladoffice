// SPDX-License-Identifier: Apache-2.0
// The build's folders (apps/web/config/heavy-files.ts), defined by the web app's Vite config.
interface ImportMetaEnv {
  /** the speech files' folder, '' when the build ships none */
  readonly GLADOFFICE_TTS?: string
  /** the onnxruntime-web runtime's folder */
  readonly GLADOFFICE_ORT?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
