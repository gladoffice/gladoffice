// SPDX-License-Identifier: Apache-2.0
declare const __GLADOFFICE_CLOUD_STORAGE__: CloudStorageBuild | null | undefined

/** What a build with Google Drive knows of it (docs/spec/cloud-storage.md, 1) */
export interface CloudStorageBuild {
  /** Drive's address */
  api: string
  /** on the web */
  site?: {
    /** the app's own origin, where the sign-in's answer comes back */
    app: string
    /** the helper site's address */
    helper: string
  }
  /** in the desktop app (docs/spec/cloud-storage.md, 7) */
  desktop?: {
    client: string
    /** part of every copy of the app, so no secret; Google asks for it all the same */
    secret: string
    /** where a code becomes a token */
    tokens: string
  }
}

/** null in a build without a client id: then nothing of it is in the build */
export const CLOUD_STORAGE: CloudStorageBuild | null =
  typeof __GLADOFFICE_CLOUD_STORAGE__ === 'undefined' ? null : __GLADOFFICE_CLOUD_STORAGE__
