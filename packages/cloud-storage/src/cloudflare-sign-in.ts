// SPDX-License-Identifier: Apache-2.0
// Cloudflare's sign-in with its answer heard on this computer (docs/spec/publish-sign-in.md, 3).
import { Loopback } from './loopback'
import { cloudflareAsk, cloudflareGrant, type Asking, type Tokens } from './sign-in'
import { CLOUDFLARE_HOST, CLOUDFLARE_PATH, CLOUDFLARE_PORTS } from './sign-in-clients'
import { PublishError } from './site'

const PATIENCE_MS = 10 * 60_000

/** Listens, and answers the page to open and the tokens to wait for; `said` is what the browser shows at the end. */
export async function cloudflareSignIn(
  asking: Asking,
  said: string,
  { ports = CLOUDFLARE_PORTS, patience = PATIENCE_MS } = {},
): Promise<{ address: string; tokens: Promise<Tokens> }> {
  const { client, signal } = asking
  const back = new Loopback({ host: CLOUDFLARE_HOST, ports, path: CLOUDFLARE_PATH, said, patience })
  const cancel = () => back.fail('cancelled')
  if (signal?.aborted) cancel()
  signal?.addEventListener('abort', cancel, { once: true })
  const failed = ({ message }: Error): never => {
    if (message === 'port') throw new PublishError('port')
    if (message === 'failed') throw new PublishError('refused', 'the listener failed')
    throw new PublishError(signal?.aborted ? 'cancelled' : 'expired')
  }
  const asked = await cloudflareAsk(client, (state) => back.listen(state).catch(failed))
  const tokens = back.answer.catch(failed).then((came) => cloudflareGrant(asked, came, asking))
  tokens.catch(() => {})
  return { address: asked.address, tokens }
}
