// SPDX-License-Identifier: Apache-2.0
// What a place a website can be published to gives the Publish dialog (docs/spec/publish-site.md, 1).
import type { PublishedSites } from '@gladoffice/platform/site-place'
import type { Component } from 'svelte'
import type { Framework } from '../export/dialog-exports'

export interface Sent {
  done: number
  total: number
}

/** how a publish ended; `record` is what the document keeps of it, also after some failures */
export type Outcome = { record?: PublishedSites } & (
  | {
      address: string
      note?: string
      /** what is said in place of "Your website is online." */
      said?: string
    }
  /** null: the person stopped it */
  | { failure: string | null }
)

/** A target holds its fields' state, so a rune class; the dialog makes it anew each time. */
export interface PublishTarget {
  readonly id: keyof PublishedSites
  /** its name, a proper noun in every language */
  readonly label: string
  /** the fields and what is said below them; they get the target itself */
  readonly Fields: Component<{ target: never; disabled: boolean }>
  /** what is left to do once it is published */
  readonly Done?: Component<{ target: never }>
  /** the export it takes: the website's files, or its project of a framework */
  readonly form: 'folder' | Framework
  /** whether the fields are filled in */
  readonly ready: boolean
  /** a token is kept, which Forget token removes */
  readonly kept: boolean
  /** the address of the page that edits the published website's articles */
  readonly articles?: string | undefined
  /** what is wrong with the fields, before anything is exported */
  problem(): string | null
  /** sends the export, a zip; nothing leaves the computer before this call */
  publish(zip: Uint8Array<ArrayBuffer>, onSent: (sent: Sent) => void): Promise<Outcome>
  cancel(): void
  /** rejects when the token could not be removed */
  forget(): Promise<void>
}
