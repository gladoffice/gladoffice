#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * A fake ACP agent for tests (docs/spec/ai-acp.md): newline-delimited JSON-RPC 2.0 on
 * stdin/stdout, protocol version 1. Not a package export; tests start it by path.
 *
 * Options (arguments):
 *   --auth            session/new answers -32000 until `authenticate` with method "agent-login"
 *   --auth-fails      `authenticate` always fails
 *   --no-initialize   never answers initialize (a start that hangs)
 *   --exit-at-start   exits with code 3 before reading anything
 *   --stderr          writes a fake secret to stderr at start (must never be shown)
 *
 * What a prompt does is read from its text, one instruction per line; any other line is
 * ignored. Without an instruction the agent answers "echo: <text>".
 *   say <text>        an agent_message_chunk with <text>
 *   think <text>      an agent_thought_chunk
 *   tool <title>      a tool_call, then a completed tool_call_update with output "done"
 *   permission <title> asks session/request_permission offering Allow (allow_once), Always
 *                     allow (allow_always) and Reject (reject_once); says what was picked:
 *                     "allowed", "allowed always", "denied", "denied always" or "cancelled"
 *   permission-reversed <title> the same, listing Always allow, Allow, Always reject, Reject
 *   permission-always <title>   the same, offering only Always allow and Always reject
 *   big <n>           one agent_message_chunk of <n> characters ("x" repeated)
 *   wait              waits until session/cancel, then answers stopReason "cancelled"
 *   exit <code>       exits at once with that code
 *   stop <reason>     ends the turn with that stopReason (default end_turn)
 *   mcp <tool> <json> calls the tool on the first MCP server of session/new (stdio) and
 *                     reports its first text block as a tool_call titled with the tool name
 *   env <NAME>        says the value of the MCP server entry's env NAME ("unset" when absent)
 *   cwd               says the session's cwd
 *
 * Every message received, and every MCP answer (prefixed `mcp< `), is also appended as one
 * line to $FAKE_ACP_LOG when it is set.
 */
import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const args = new Set(process.argv.slice(2))
const log = process.env.FAKE_ACP_LOG
if (args.has('--stderr')) process.stderr.write('token=sk-fake-secret-do-not-show\n')
if (args.has('--exit-at-start')) process.exit(3)

let authenticated = !args.has('--auth')
let nextId = 1
const pending = new Map()
const sessions = new Map()
const cancels = new Map()

const write = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
const answer = (id, result) => write({ id, result })
const fail = (id, code, message) => write({ id, error: { code, message } })
const notify = (method, params) => write({ method, params })
const request = (method, params) =>
  new Promise((resolve) => {
    const id = nextId++
    pending.set(id, resolve)
    write({ id, method, params })
  })
const update = (sessionId, body) => notify('session/update', { sessionId, update: body })
const say = (sessionId, text) =>
  update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })

const input = createInterface({ input: process.stdin })
input.on('line', (line) => {
  if (!line.trim()) return
  if (log) appendFileSync(log, line + '\n')
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  if (msg.method === undefined && pending.has(msg.id)) {
    const resolve = pending.get(msg.id)
    pending.delete(msg.id)
    resolve(msg)
    return
  }
  handle(msg).catch((error) => {
    if (msg.id !== undefined) fail(msg.id, -32603, String(error?.message ?? error))
  })
})
input.on('close', () => process.exit(0))

async function handle(msg) {
  const { id, method, params } = msg
  switch (method) {
    case 'initialize':
      if (args.has('--no-initialize')) return
      return answer(id, {
        protocolVersion: 1,
        agentCapabilities: { loadSession: false, promptCapabilities: {} },
        agentInfo: { name: 'fake-acp-agent', version: '1.0.0' },
        authMethods: args.has('--auth')
          ? [
              { id: 'terminal-login', name: 'Terminal', type: 'terminal', args: ['--login'] },
              { id: 'agent-login', name: 'Sign in', description: 'Opens the browser' },
            ]
          : [],
      })
    case 'authenticate':
      if (args.has('--auth-fails') || params?.methodId !== 'agent-login')
        return fail(id, -32000, 'Authentication failed: token=sk-fake-secret-do-not-show')
      authenticated = true
      return answer(id, {})
    case 'session/new': {
      if (!authenticated) return fail(id, -32000, 'Authentication required')
      const sessionId = `fake-session-${sessions.size + 1}`
      sessions.set(sessionId, { cwd: params?.cwd, mcp: params?.mcpServers?.[0] })
      return answer(id, { sessionId })
    }
    case 'session/cancel':
      cancels.get(params?.sessionId)?.()
      return
    case 'session/prompt':
      return answer(id, await prompt(params))
    default:
      if (id !== undefined) fail(id, -32601, 'Method not found')
  }
}

const ANSWERS = {
  allow_once: 'allowed',
  allow_always: 'allowed always',
  reject_once: 'denied',
  reject_always: 'denied always',
}

async function prompt({ sessionId, prompt: blocks }) {
  const session = sessions.get(sessionId)
  if (!session) throw new Error('unknown session')
  const text = blocks
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
  let acted = false
  let stopReason = 'end_turn'
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const space = line.indexOf(' ')
    const verb = space < 0 ? line : line.slice(0, space)
    const rest = space < 0 ? '' : line.slice(space + 1)
    switch (verb) {
      case 'say':
        say(sessionId, rest)
        break
      case 'think':
        update(sessionId, {
          sessionUpdate: 'agent_thought_chunk',
          content: { type: 'text', text: rest },
        })
        break
      case 'tool': {
        const toolCallId = `tool-${nextId++}`
        update(sessionId, {
          sessionUpdate: 'tool_call',
          toolCallId,
          title: rest,
          kind: 'edit',
          status: 'in_progress',
          rawInput: { title: rest },
        })
        update(sessionId, {
          sessionUpdate: 'tool_call_update',
          toolCallId,
          status: 'completed',
          content: [{ type: 'content', content: { type: 'text', text: 'done' } }],
        })
        break
      }
      case 'permission':
      case 'permission-reversed':
      case 'permission-always': {
        const toolCallId = `tool-${nextId++}`
        update(sessionId, {
          sessionUpdate: 'tool_call',
          toolCallId,
          title: rest,
          kind: 'edit',
          status: 'pending',
        })
        const once = { optionId: 'yes', name: 'Allow', kind: 'allow_once' }
        const always = { optionId: 'always', name: 'Always allow', kind: 'allow_always' }
        const reject = { optionId: 'no', name: 'Reject', kind: 'reject_once' }
        const never = { optionId: 'never', name: 'Always reject', kind: 'reject_always' }
        const options =
          verb === 'permission'
            ? [once, always, reject]
            : verb === 'permission-reversed'
              ? [always, once, never, reject]
              : [always, never]
        const reply = await request('session/request_permission', {
          sessionId,
          toolCall: { toolCallId, title: rest },
          options,
        })
        const outcome = reply.result?.outcome
        const picked =
          outcome?.outcome === 'selected'
            ? options.find((o) => o.optionId === outcome.optionId)
            : undefined
        const said = picked ? ANSWERS[picked.kind] : 'cancelled'
        say(sessionId, said)
        if (said === 'cancelled') return { stopReason: 'cancelled' }
        break
      }
      case 'big':
        say(sessionId, 'x'.repeat(Number(rest) || 0))
        break
      case 'wait':
        await new Promise((resolve) => cancels.set(sessionId, resolve))
        cancels.delete(sessionId)
        return { stopReason: 'cancelled' }
      case 'exit':
        process.exit(Number(rest) || 0)
        break
      case 'stop':
        stopReason = rest || 'end_turn'
        break
      case 'mcp': {
        const at = rest.indexOf(' ')
        const tool = at < 0 ? rest : rest.slice(0, at)
        const input = at < 0 ? {} : JSON.parse(rest.slice(at + 1))
        const output = await callMcp(session, tool, input)
        const toolCallId = `tool-${nextId++}`
        update(sessionId, {
          sessionUpdate: 'tool_call',
          toolCallId,
          title: tool,
          kind: 'other',
          status: 'in_progress',
          rawInput: input,
        })
        update(sessionId, {
          sessionUpdate: 'tool_call_update',
          toolCallId,
          status: output.isError ? 'failed' : 'completed',
          content: [{ type: 'content', content: { type: 'text', text: output.text } }],
        })
        break
      }
      case 'env': {
        const entry = session.mcp?.env?.find((e) => e.name === rest)
        say(sessionId, entry ? entry.value : 'unset')
        break
      }
      case 'cwd':
        say(sessionId, String(session.cwd))
        break
      default:
        continue
    }
    acted = true
  }
  if (!acted) say(sessionId, `echo: ${text}`)
  return { stopReason }
}

/** One MCP stdio client per session, started on first use (MCP 2025-06-18 framing: lines). */
async function callMcp(session, tool, input) {
  if (!session.mcp) return { text: 'no MCP server', isError: true }
  if (!session.mcpClient) {
    const env = { ...process.env }
    for (const { name, value } of session.mcp.env ?? []) env[name] = value
    const child = spawn(session.mcp.command, session.mcp.args ?? [], {
      env,
      stdio: ['pipe', 'pipe', 'inherit'],
    })
    const waiting = new Map()
    let id = 0
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (log) appendFileSync(log, `mcp< ${line}\n`)
      try {
        const msg = JSON.parse(line)
        waiting.get(msg.id)?.(msg)
        waiting.delete(msg.id)
      } catch {
        /* not ours */
      }
    })
    const call = (method, params) =>
      new Promise((resolve) => {
        const n = ++id
        waiting.set(n, resolve)
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n')
      })
    await call('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'fake-acp-agent', version: '1.0.0' },
    })
    child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
    )
    session.mcpClient = { call }
  }
  const reply = await session.mcpClient.call('tools/call', { name: tool, arguments: input })
  if (reply.error) return { text: reply.error.message, isError: true }
  const first = reply.result?.content?.find((c) => c.type === 'text')
  return { text: first?.text ?? '', isError: !!reply.result?.isError }
}
