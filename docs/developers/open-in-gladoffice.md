<!-- SPDX-License-Identifier: Apache-2.0 -->

# Open in GladOffice from your website

How your website opens a file in GladOffice and gets the edited file back, with no server between them.

The file goes from your page to GladOffice inside the user's browser. There is no account, no
key and no size limit of ours, and any file GladOffice opens works: .docx, .xlsx, .pptx, .pdf,
pictures, sound, text and its own formats.

[open-in-gladoffice.html](open-in-gladoffice.html) is a complete page to copy from. The full
specification is [open-api.md](../spec/open-api.md).

## Send a file

Open GladOffice in a click, with your own origin in the address, and wait for `ready`:

```js
const GLADOFFICE = 'https://gladoffice.com'
const from = encodeURIComponent(location.origin)
const tab = window.open(`${GLADOFFICE}/open#from=${from}`, '_blank')

window.addEventListener('message', async ({ source, origin, data }) => {
  if (source !== tab || origin !== GLADOFFICE) return

  if (data.type === 'ready') {
    tab.postMessage({ type: 'open', name: 'report.docx', file: blob }, GLADOFFICE)
  }
  if (data.type === 'save') {
    const answer = await fetch('/files/report.docx', { method: 'PUT', body: data.file })
    tab.postMessage({ type: answer.ok ? 'saved' : 'save-failed', id: data.id }, GLADOFFICE)
  }
})
```

`file` is a `Blob` or an `ArrayBuffer`. `name` needs its ending, as it tells the format.
GladOffice shows the user your site's address and the file's name, and opens it only when they
agree. One tab takes one file.

## Take the edited file back

Every time the user saves you get `{ type: 'save', id, name, file }`. `file` is a `File` in the
format you sent. Answer with the same `id`:

- `{ type: 'saved', id }` once you have stored it. Only then does GladOffice show the document as
  saved.
- `{ type: 'save-failed', id }` if you could not. The user is told, and can try again or save the
  file on their own device.

Without an answer in two minutes the save counts as failed. `{ type: 'cancelled' }` says that the
user did not want to open the file.

## Rules that keep it safe

- Check both `source` and `origin` of every message, as above, and always name
  `https://gladoffice.com` as the target. Never use `'*'`.
- Treat the file you get back as you treat any upload.

## When it does not work

- **GladOffice says that no website is sending a file.** The link between the tabs was cut. Do
  not open the tab with `noopener`, and do not send `Cross-Origin-Opener-Policy: same-origin` on
  the page that opens it; `same-origin-allow-popups` works.
- **`ready` never comes.** The origin after `#from=` must be exactly your page's
  `location.origin`: `https:`, or `http://localhost` and `http://127.0.0.1` while you develop.
- **The tab does not open.** Call `window.open` right in the click, not after an `await`.
- **Saving stopped working.** The user closed or reloaded the first tab, or your page is gone.
  They can still save the document on their device.

GladOffice cannot be embedded in a frame.
