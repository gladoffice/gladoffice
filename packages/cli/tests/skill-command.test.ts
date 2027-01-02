// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const REPO = resolve(__dirname, '../../..')
const bundledVersion = /^\s+version:\s*(\S+)/m.exec(
  readFileSync(join(REPO, 'skills/gladoffice/SKILL.md'), 'utf-8'),
)![1]!

function fakeMachine(agents: string[]) {
  const home = tempDir()
  for (const dot of agents) mkdirSync(join(home, dot), { recursive: true })
  const userData = join(home, 'userData')
  mkdirSync(userData)
  return { home, env: { GLADOFFICE_HOME: home, GLADOFFICE_CONFIG_DIR: userData } }
}

/** The bundled skills (docs/spec/ai.md, The design skill): folder name → files in it. */
const SKILLS: Record<string, string[]> = {
  gladoffice: [
    'SKILL.md',
    'audio.md',
    'design.md',
    'docs.md',
    'errors.md',
    'files.md',
    'image.md',
    'live.md',
    'music.md',
    'pdf.md',
    'sheets.md',
    'slides.md',
    'subtitles.md',
    'svg.md',
    'text.md',
    'viewers.md',
    'everyday.md',
  ],
  'gladoffice-design': ['SKILL.md', 'guide.md'],
}

describe('gladoffice skill', () => {
  it('the bundled folders hold exactly the files listed here', () => {
    for (const [name, files] of Object.entries(SKILLS))
      expect(readdirSync(join(REPO, 'skills', name)).sort()).toEqual([...files].sort())
  })

  it('path prints the bundled SKILL.md', async () => {
    const r = await run(['skill', 'path', '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toMatchObject({ version: bundledVersion })
    expect(existsSync(r.json().detail.path)).toBe(true)
    const skills = r.json().detail.skills as Array<{ name: string; path: string }>
    expect(skills.map((s) => s.name)).toEqual(Object.keys(SKILLS))
    for (const s of skills) expect(existsSync(s.path)).toBe(true)
  })

  it("install puts both skill folders in every agent's skills directory", async () => {
    const dots: Record<string, string> = {
      'claude-code': '.claude',
      codex: '.codex',
      cursor: '.cursor',
      gemini: '.gemini',
      copilot: '.copilot',
      opencode: join('.config', 'opencode'),
      windsurf: join('.codeium', 'windsurf'),
    }
    const m = fakeMachine(Object.values(dots))
    const r = await run(['skill', 'install', 'all', '--json'], { env: m.env })
    expect(r.code, r.stdout).toBe(0)
    const rows = r.json().detail.agents as Array<Record<string, unknown>>
    expect(rows).toHaveLength(Object.keys(dots).length * Object.keys(SKILLS).length)
    for (const [agent, dot] of Object.entries(dots)) {
      for (const [name, files] of Object.entries(SKILLS)) {
        expect(rows).toContainEqual(
          expect.objectContaining({ agent, skill: name, action: 'written', status: 'installed' }),
        )
        for (const file of files) {
          expect(readFileSync(join(m.home, dot, 'skills', name, file), 'utf-8')).toBe(
            readFileSync(join(REPO, 'skills', name, file), 'utf-8'),
          )
        }
      }
    }
    const listed = await run(['skill', 'list', '--json'], { env: m.env })
    const list = listed.json().detail.agents as Array<Record<string, unknown>>
    expect(
      list.filter((a) => a.skill === 'gladoffice-design' && a.status === 'installed'),
    ).toHaveLength(Object.keys(dots).length)

    // an edit to any file of the design skill counts as a hand edit
    const guide = join(m.home, '.claude', 'skills', 'gladoffice-design', 'guide.md')
    writeFileSync(guide, `${readFileSync(guide, 'utf-8')}\nmy notes\n`)
    const edited = await run(['skill', 'install', 'claude-code', '--json'], { env: m.env })
    expect(edited.code).toBe(2)
    expect(edited.json().detail).toMatchObject({ skill: 'gladoffice-design', status: 'modified' })
    const forced = await run(['skill', 'install', 'claude-code', '--force', '--json'], {
      env: m.env,
    })
    expect(forced.code).toBe(0)
    expect(readFileSync(guide, 'utf-8')).toBe(
      readFileSync(join(REPO, 'skills/gladoffice-design/guide.md'), 'utf-8'),
    )
  })

  it('list shows every agent with detection and install state', async () => {
    const m = fakeMachine(['.claude', '.cursor'])
    const r = await run(['skill', 'list', '--json'], { env: m.env })
    expect(r.code).toBe(0)
    const agents = r.json().detail.agents as Array<Record<string, unknown>>
    expect(agents.map((a) => a.agent)).toContain('codex')
    const claude = agents.find((a) => a.agent === 'claude-code')!
    expect(claude).toMatchObject({
      detected: true,
      status: 'missing',
      installed_version: null,
      up_to_date: false,
      skills_dir: join(m.home, '.claude', 'skills'),
    })
    expect(agents.find((a) => a.agent === 'codex')).toMatchObject({ detected: false })
    expect(r.json().detail.bundled_version).toBe(bundledVersion)
    expect((await run(['skill', '--list'], { env: m.env })).stdout).toContain('2 agent(s) detected')
  })

  it('install writes the skill, records it in the app ledger and is idempotent', async () => {
    const m = fakeMachine(['.claude'])
    const first = await run(['skill', 'install', 'claude-code', '--json'], { env: m.env })
    expect(first.code).toBe(0)
    const path = join(m.home, '.claude', 'skills', 'gladoffice', 'SKILL.md')
    expect(readFileSync(path, 'utf-8')).toBe(
      readFileSync(join(REPO, 'skills/gladoffice/SKILL.md'), 'utf-8'),
    )
    expect(first.json().detail.agents[0]).toMatchObject({
      agent: 'claude-code',
      skill: 'gladoffice',
      action: 'written',
      status: 'installed',
      installed_version: bundledVersion,
    })
    const settings = JSON.parse(
      readFileSync(join(m.env.GLADOFFICE_CONFIG_DIR, 'settings.json'), 'utf-8'),
    )
    expect(settings.agentSkillInstalls[path]).toMatchObject({
      version: bundledVersion,
      channel: 'cli',
    })

    const again = await run(['skill', 'install', 'claude-code', '--json'], { env: m.env })
    expect(again.code).toBe(0)
    expect(again.json().warnings).toEqual([
      expect.objectContaining({ code: 'already_up_to_date' }),
      expect.objectContaining({ code: 'already_up_to_date' }),
    ])
    expect(again.json().detail.agents[0].action).toBe('unchanged')

    const listed = await run(['skill', 'list', '--json'], { env: m.env })
    expect(
      listed
        .json()
        .detail.agents.find((a: any) => a.agent === 'claude-code' && a.skill === 'gladoffice'),
    ).toMatchObject({
      status: 'installed',
      up_to_date: true,
    })
  })

  it('install all covers only detected agents; unknown or absent agents are refused', async () => {
    const m = fakeMachine(['.claude', '.codex'])
    const all = await run(['skill', 'install', 'all', '--json'], { env: m.env })
    expect(all.code).toBe(0)
    expect(
      all
        .json()
        .detail.agents.map((a: any) => `${a.agent} ${a.skill}`)
        .sort(),
    ).toEqual([
      'claude-code gladoffice',
      'claude-code gladoffice-design',
      'codex gladoffice',
      'codex gladoffice-design',
    ])

    const typo = await run(['skill', 'install', 'claud-code', '--json'], { env: m.env })
    expect(typo.code).toBe(1)
    expect(typo.json()).toMatchObject({ code: 'unsupported' })
    expect(typo.json().suggestion).toContain('claude-code')

    const absent = await run(['skill', 'install', 'cursor', '--json'], { env: m.env })
    expect(absent.code).toBe(1)
    expect(absent.json().code).toBe('unsupported')
    expect(existsSync(join(m.home, '.cursor'))).toBe(false)

    const forced = await run(['skill', 'install', 'cursor', '--force', '--json'], { env: m.env })
    expect(forced.code).toBe(0)
    expect(existsSync(join(m.home, '.cursor', 'skills', 'gladoffice', 'SKILL.md'))).toBe(true)
  })

  it('refuses to downgrade a newer skill or overwrite a hand-edited one without --force', async () => {
    const m = fakeMachine(['.claude'])
    const dir = join(m.home, '.claude', 'skills', 'gladoffice')
    mkdirSync(dir, { recursive: true })
    const path = join(dir, 'SKILL.md')
    writeFileSync(path, '---\nname: gladoffice\nmetadata:\n  version: 99.0.0\n---\nfuture\n')
    const newer = await run(['skill', 'install', 'claude-code', '--json'], { env: m.env })
    expect(newer.code).toBe(2)
    expect(newer.json()).toMatchObject({ code: 'output_exists', detail: { status: 'newer' } })

    writeFileSync(path, '---\nname: other-skill\n---\nx\n')
    const occupied = await run(['skill', 'install', 'claude-code', '--force', '--json'], {
      env: m.env,
    })
    expect(occupied.code).toBe(2)
    expect(occupied.json().detail.status).toBe('occupied')

    writeFileSync(path, '---\nname: gladoffice\nmetadata:\n  version: 0.0.1\n---\nold\n')
    const foreign = await run(['skill', 'install', 'claude-code', '--json'], { env: m.env })
    expect(foreign.code).toBe(0)
    expect(foreign.json().detail.agents[0].action).toBe('written')

    writeFileSync(path, readFileSync(path, 'utf-8') + '\nedited\n')
    const modified = await run(['skill', 'install', 'claude-code', '--json'], { env: m.env })
    expect(modified.code).toBe(2)
    expect(modified.json().detail.status).toBe('modified')
    const forced = await run(['skill', 'install', 'claude-code', '--force', '--json'], {
      env: m.env,
    })
    expect(forced.code).toBe(0)
  })

  it('installs into an arbitrary folder with --dir, resolved against the working directory', async () => {
    const m = fakeMachine([])
    const dir = join(m.home, 'elsewhere')
    const r = await run(['skill', 'install', '--dir', 'elsewhere', '--json'], {
      env: m.env,
      cwd: m.home,
    })
    expect(r.code).toBe(0)
    expect(existsSync(join(dir, 'gladoffice', 'SKILL.md'))).toBe(true)
    expect(r.json().detail.agents[0]).toMatchObject({ agent: null, skills_dir: dir })
    const settings = JSON.parse(
      readFileSync(join(m.env.GLADOFFICE_CONFIG_DIR, 'settings.json'), 'utf-8'),
    )
    expect(Object.keys(settings.agentSkillInstalls)).toEqual([
      join(dir, 'gladoffice', 'SKILL.md'),
      join(dir, 'gladoffice-design', 'SKILL.md'),
    ])
    const none = await run(['skill', 'install', 'all', '--json'], { env: m.env })
    expect(none.code).toBe(1)
  })

  it('creates the app data folder for the ledger on a machine that never ran the app', async () => {
    const m = fakeMachine(['.claude'])
    const env = { ...m.env, GLADOFFICE_CONFIG_DIR: join(m.home, 'never', 'launched') }
    const r = await run(['skill', 'install', 'claude-code', '--json'], { env })
    expect(r.code).toBe(0)
    expect(existsSync(join(env.GLADOFFICE_CONFIG_DIR, 'settings.json'))).toBe(true)
  })

  it('install all refuses before writing anything when one target is blocked', async () => {
    const m = fakeMachine(['.claude', '.codex'])
    const codex = join(m.home, '.codex', 'skills', 'gladoffice')
    mkdirSync(codex, { recursive: true })
    writeFileSync(join(codex, 'SKILL.md'), '---\nname: other-skill\n---\nx\n')
    const r = await run(['skill', 'install', 'all', '--json'], { env: m.env })
    expect(r.code).toBe(2)
    expect(r.json().detail).toMatchObject({
      agent: 'codex',
      skill: 'gladoffice',
      status: 'occupied',
    })
    expect(existsSync(join(m.home, '.claude', 'skills', 'gladoffice'))).toBe(false)
    expect(existsSync(join(m.env.GLADOFFICE_CONFIG_DIR, 'settings.json'))).toBe(false)
  })
})
