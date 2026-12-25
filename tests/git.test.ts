import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { openDb } from '../src/main/db'
import { createProject, listOverviews } from '../src/main/db/projects'
import { saveSettings } from '../src/main/db/settings'
import { discoverRepos, scanAll } from '../src/main/git'

// Starting Git is slow on a busy computer.
vi.setConfig({ testTimeout: 30_000 })

const HOUR = 3_600_000
const now = Math.floor(Date.now() / 1000) * 1000
let root: string

function git(folder: string, args: string[], at = now): void {
  const date = new Date(at).toISOString()
  const who = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false']
  execFileSync('git', [...who, ...args], {
    cwd: folder,
    stdio: 'ignore',
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  })
}

function repo(name: string): string {
  const folder = join(root, name)
  mkdirSync(folder)
  git(folder, ['init', '-b', 'main'])
  return folder
}

const commit = (folder: string, message: string, at: number) =>
  git(folder, ['commit', '--allow-empty', '-m', message], at)

async function stateOf(folder: string) {
  createProject({ name: folder, repoPath: folder })
  await scanAll()
  return listOverviews().find((project) => project.repoPath === folder)!.git!
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'buddy-git-'))
  const busy = repo('busy')
  commit(busy, 'Old start', now - 30 * 24 * HOUR)
  commit(busy, 'On main', now - 50 * HOUR)
  git(busy, ['checkout', '-b', 'feature'])
  commit(busy, 'Newer, on a branch: "quoted" ünïcode', now - 2 * HOUR)
  git(busy, ['checkout', 'main'])
  writeFileSync(join(busy, 'one file.txt'), '1')
  writeFileSync(join(busy, 'two.txt'), '2')
  git(busy, ['add', 'two.txt'])
  commit(repo('older'), 'Only one', now - 400 * HOUR)
  repo('empty')
  mkdirSync(join(root, 'plain'))
}, 30_000)

afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))

beforeEach(() => openDb(':memory:'))

test('reads the latest commit of any branch and what is not committed, without touching the index', async () => {
  const index = join(root, 'busy', '.git', 'index')
  const before = readFileSync(index)
  expect(await stateOf(join(root, 'busy'))).toMatchObject({
    branch: 'main',
    lastCommitAt: now - 2 * HOUR,
    lastCommitMessage: 'Newer, on a branch: "quoted" ünïcode',
    commits7d: 2,
    uncommitted: 2,
    error: null,
  })
  expect(readFileSync(index).equals(before)).toBe(true)
})

test('a repository without commits is not an error', async () => {
  expect(await stateOf(join(root, 'empty'))).toMatchObject({ branch: 'main', lastCommitAt: null, commits7d: 0, error: null })
})

test('commits on a detached HEAD count', async () => {
  const folder = repo('detached')
  commit(folder, 'First', now - 90 * HOUR)
  git(folder, ['checkout', '--detach'])
  commit(folder, 'Loose', now - HOUR)
  expect(await stateOf(folder)).toMatchObject({ branch: null, lastCommitMessage: 'Loose', commits7d: 2 })
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
})

test('says why a folder cannot be read', async () => {
  expect((await stateOf(join(root, 'plain'))).error).toBe('This folder is not a Git repository.')
  expect((await stateOf(join(root, 'gone'))).error).toBe('This folder no longer exists.')
})

test('offers unused repositories one level deep, latest commit first', async () => {
  saveSettings({ projectsRoot: root })
  expect((await discoverRepos()).map((found) => found.name)).toEqual(['busy', 'older', 'empty'])
  createProject({ name: 'Busy', repoPath: `${join(root, 'BUSY')}\\` })
  expect((await discoverRepos()).map((found) => found.name)).toEqual(['older', 'empty'])
  saveSettings({ projectsRoot: join(root, 'gone') })
  await expect(discoverRepos()).rejects.toThrow('cannot be read')
})

test('offers the chosen folder itself when it is a repository, until it is a project', async () => {
  const folder = join(root, 'busy')
  saveSettings({ projectsRoot: folder })
  expect(await discoverRepos()).toEqual([{ name: 'busy', path: folder, lastCommitAt: now - 2 * HOUR }])
  createProject({ name: 'busy', repoPath: folder })
  expect(await discoverRepos()).toEqual([])
})
