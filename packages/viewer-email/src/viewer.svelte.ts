// SPDX-License-Identifier: Apache-2.0
/** The Email viewer's content and converters (docs/spec/viewers.md, Email). */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import type { Converter, Viewer } from '@gladoffice/viewer-kit'
import { EMAIL_FORMATS } from './formats'
import { en, stringsFor, text, uiLang, type Strings } from './i18n'
import type { Attachment, Message } from './message'
import { parseEml } from './mime'
import EmailView from './EmailView.svelte'

const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

async function readMessage(file: OfficeFile): Promise<Message> {
  const compound = CFB_MAGIC.every((value, i) => file.bytes[i] === value)
  if (compound || /\.msg$/i.test(file.name)) {
    const { parseMsg } = await import('./msg')
    return parseMsg(file.bytes)
  }
  return parseEml(file.bytes)
}

/** the date as the reader's language writes it */
function formatDate(message: Message, lang: string): string {
  if (!message.sent) return message.date
  return new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeStyle: 'short' }).format(
    message.sent,
  )
}

// the message's own look: document content, the same in both themes
const PAGE_CSS =
  'html{background:#fff;color:#1f1f1f}body{margin:16px;font:14px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}'

export async function openEmail(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  let message: Message
  try {
    message = await readMessage(file)
  } catch (error) {
    const code = uiLang(context.lang)
    throw new Error(text(await stringsFor(code), code, 'notMessage'), { cause: error })
  }
  // the sanitizer and the frame that shows its page load only for an HTML body
  // (docs/spec/viewers.md, Budgets)
  const body = message.html
    ? await Promise.all([import('./sanitize'), import('@gladoffice/ui/content-frame')]).then(
        async ([m, { contentFrame }]) =>
          contentFrame('show', {
            html: m.bodyDocument(await m.sanitizeHtml(message.html!, message.inline), PAGE_CSS),
          }),
      )
    : undefined

  const state = $state({ lang: context.lang, strings: en as Strings })
  async function setLang(lang: string) {
    state.lang = lang
    const strings = await stringsFor(uiLang(lang))
    if (state.lang === lang) state.strings = strings
  }
  void setLang(context.lang)

  const asFile = (attachment: Attachment): OfficeFile => ({
    id: crypto.randomUUID(),
    name: attachment.name,
    bytes: attachment.bytes.slice(),
    mimeType: attachment.mimeType,
    lastModified: message.sent?.getTime() ?? Date.now(),
  })

  const converters: Converter[] = [
    {
      ...EMAIL_FORMATS.pdf,
      async convert() {
        const { emailPdf } = await import('./email-pdf')
        return emailPdf(message, state.strings, formatDate(message, state.lang))
      },
    },
    {
      ...EMAIL_FORMATS.eml,
      async convert() {
        if (/\.eml$/i.test(file.name)) return file.bytes.slice()
        const { writeEml } = await import('./eml-write')
        return writeEml(message)
      },
    },
  ]

  return {
    mount(target) {
      const app = mount(EmailView, {
        target,
        props: {
          message,
          body,
          get lang() {
            return state.lang
          },
          get strings() {
            return state.strings
          },
          date: (lang: string) => formatDate(message, lang),
          onOpen: context.openNew ? (a: Attachment) => context.openNew!(asFile(a)) : undefined,
          // Open only for what the shell opens; Save always (docs/spec/viewers.md, Shell)
          canOpen: (a: Attachment) => context.canOpen?.(a.name, a.mimeType) ?? true,
          onSave: (a: Attachment) => void context.exportFile(asFile(a)),
        },
      })
      return () => void unmount(app)
    },
    converters,
    reader: () => import('./reader').then((m) => m.emailReader(message)),
    setLang: (lang) => void setLang(lang),
  }
}
