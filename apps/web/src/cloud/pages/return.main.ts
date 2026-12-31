// SPDX-License-Identifier: Apache-2.0
// The page Google's answer comes back to, on the app's own origin (docs/spec/cloud-storage.md, 3).
import { cloudChannel, type CloudAnswer } from '../channel'

const answer: Partial<CloudAnswer> = Object.fromEntries(new URLSearchParams(location.hash.slice(1)))
history.replaceState(null, '', location.pathname)
if (answer.nonce) {
  const channel = new BroadcastChannel(cloudChannel(answer.nonce))
  // the shell has it: the window closes, or where a browser keeps it open says that it is done
  channel.onmessage = ({ data }: MessageEvent<{ text?: string }>) => {
    if (typeof data.text !== 'string') return
    document.body.textContent = data.text
    window.close()
  }
  channel.postMessage(answer)
}
