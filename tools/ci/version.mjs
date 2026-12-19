#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// The release version in every file that holds it (VERSION_FILES in release-check.mjs;
// docs/RELEASE.md, docs/testing/ci.md):
//
//   node tools/ci/version.mjs set <version>   bun run version:set: write it everywhere
//   node tools/ci/version.mjs check           bun run check:versions: every file agrees with package.json
//   node tools/ci/version.mjs tag <version>   bun run release:tag: set, release check, commit, annotated tag
//
// The tag is never pushed here: pushing and the release workflow stay manual.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION_FILES, compareVersions, versionProblems } from './release-check.mjs'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))

// the identity of every commit in the public history
const IDENTITY = ['-c', 'user.name=Tom Chen', '-c', 'user.email=tomchen.org@gmail.com']

const reader = (root) => (path) => readFileSync(join(root, path), 'utf8')
const rootVersion = (root) => JSON.parse(reader(root)('package.json')).version

/** Each place whose version differs from the root package.json's, as a sentence. */
export function versionDisagreements(root = repoRoot) {
  const read = reader(root)
  const version = rootVersion(root)
  return Object.entries(VERSION_FILES).flatMap(([label, [file, pattern]]) => {
    const found = pattern.exec(read(file))?.[2]
    return found === version ? [] : [`${label} says ${found}, package.json ${version}`]
  })
}

/**
 * Writes `version` into every place of VERSION_FILES; refuses one that is not semver or not
 * newer than the current one, and writes nothing when any place cannot be found.
 * @returns {string[]} the files written
 */
export function setVersion(version, root = repoRoot) {
  const current = rootVersion(root)
  if (compareVersions(version, current) <= 0)
    throw new Error(`${version} is not newer than the current ${current}`)
  const read = reader(root)
  const texts = new Map()
  for (const [label, [file, pattern]] of Object.entries(VERSION_FILES)) {
    const text = texts.get(file) ?? read(file)
    if (!pattern.test(text)) throw new Error(`${label}: no version found`)
    texts.set(
      file,
      text.replace(pattern, (_, head) => head + version),
    )
  }
  for (const [file, text] of texts) writeFileSync(join(root, file), text)
  return [...texts.keys()]
}

/**
 * `version:set`, the release check, the commit "Version <version>" and the annotated tag
 * v<version>, in a clean tree only. Returns the branch the commit is on.
 */
export function tagRelease(version, root = repoRoot) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  if (git('status', '--porcelain'))
    throw new Error('the working tree has changes: commit or remove them first')
  const tag = `v${version}`
  if (git('tag', '--list', tag)) throw new Error(`the tag ${tag} exists already`)
  const files = setVersion(version, root)
  const problems = versionProblems(tag, { readFile: reader(root) })
  if (problems.length)
    throw new Error(`release check: ${problems.join('; ')} (undo with git checkout -- .)`)
  git('add', '--', ...files)
  git(...IDENTITY, 'commit', '-q', '-m', `Version ${version}`)
  git(...IDENTITY, 'tag', '-a', tag, '-m', `Version ${version}`)
  return git('rev-parse', '--abbrev-ref', 'HEAD')
}

/** @param {string[]} argv */
function main(argv) {
  const [command, version] = argv
  if (command === 'check') {
    const problems = versionDisagreements()
    for (const problem of problems) console.error(problem)
    if (!problems.length) console.log(`Every version file says ${rootVersion(repoRoot)}`)
    return problems.length ? 1 : 0
  }
  if ((command === 'set' || command === 'tag') && version) {
    try {
      if (command === 'set') {
        setVersion(version)
        console.log(`Version ${version} written to ${Object.keys(VERSION_FILES).join(', ')}`)
        return 0
      }
      const branch = tagRelease(version)
      console.log(`Committed "Version ${version}" and tagged v${version} (docs/RELEASE.md):`)
      console.log(`  git push origin ${branch}    # now: the push tier, then the release suite`)
      console.log(`  git push origin v${version}    # after the green suite: starts the release`)
      return 0
    } catch (error) {
      console.error(/** @type {Error} */ (error).message)
      return 1
    }
  }
  console.error('Usage: node tools/ci/version.mjs set <version> | check | tag <version>')
  return 2
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exit(main(process.argv.slice(2)))
