import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'
import { promisify } from 'node:util'
import type { FoundRepo, GitState, Ms } from '@shared/types'
import { listProjects, saveGitState } from './db/projects'
import { getSettings } from './db/settings'

const TIMEOUT = 10_000
const AT_ONCE = 4
const WEEK = 7 * 86_400_000

const execute = promisify(execFile)

/** Runs one reading command. It takes no locks and starts no helper programs a repository may have configured. */
async function git(folder: string, ...args: string[]): Promise<string> {
  const safe = ['-C', folder, '-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false']
  const { stdout } = await execute('git', [...safe, ...args], {
    timeout: TIMEOUT,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
  })
  return stdout.trimEnd()
}

function explain(error: unknown): string {
  const { code, killed, stderr = '' } = error as { code?: string | number; killed?: boolean; stderr?: string }
  if (code === 'ENOENT') return 'Git is not installed, or not on the PATH.'
  if (killed) return 'Git took longer than 10 seconds to read this folder.'
  if (stderr.includes('not a git repository')) return 'This folder is not a Git repository.'
  if (stderr.includes('dubious ownership')) {
    return 'Another Windows user owns this folder, so Git does not read it. Add it to safe.directory in your Git settings.'
  }
  return stderr.trim().split('\n')[0] || (error instanceof Error ? error.message : String(error))
}

/** The latest commit on any local branch, or on a detached HEAD. */
async function latestCommit(folder: string, detached: boolean): Promise<{ at: Ms; subject: string } | null> {
  const line = await git(folder, 'log', '--branches', ...(detached ? ['HEAD'] : []), '-1', '--format=%ct %s')
  if (!line) return null
  const space = line.indexOf(' ')
  return { at: Number(line.slice(0, space)) * 1000, subject: line.slice(space + 1) }
}

async function readRepo(folder: string, now: Ms): Promise<GitState> {
  const state: GitState = {
    branch: null,
    lastCommitAt: null,
    lastCommitMessage: null,
    commits7d: 0,
    uncommitted: 0,
    scannedAt: now,
    error: null,
  }
  if (!existsSync(folder)) return { ...state, error: 'This folder no longer exists.' }
  try {
    const lines = (await git(folder, 'status', '--porcelain=v2', '--branch')).split('\n')
    const head = lines.find((line) => line.startsWith('# branch.head '))?.slice('# branch.head '.length)
    const detached = head === '(detached)'
    const since = new Date(now - WEEK).toISOString()
    const [commit, recent] = await Promise.all([
      latestCommit(folder, detached),
      git(folder, 'rev-list', '--count', `--since=${since}`, '--branches', ...(detached ? ['HEAD'] : [])),
    ])
    return {
      ...state,
      branch: detached ? null : (head ?? null),
      lastCommitAt: commit?.at ?? null,
      lastCommitMessage: commit?.subject ?? null,
      commits7d: Number(recent),
      uncommitted: lines.filter((line) => line && !line.startsWith('#')).length,
    }
  } catch (error) {
    return { ...state, error: explain(error) }
  }
}

/** Works through the items a few at a time, so many repositories do not start dozens of Git processes. */
async function fewAtOnce<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items]
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item)
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))
}

/** Reads every project's repository and saves its state. */
export async function scanAll(): Promise<void> {
  await fewAtOnce(listProjects(), async ({ id, repoPath }) => {
    if (!repoPath) return
    const state = await readRepo(repoPath, Date.now())
    // The project may have been removed or given another folder in the meantime.
    if (listProjects().some((project) => project.id === id && project.repoPath === repoPath)) saveGitState(id, state)
  })
}

/** The projects folder itself, when it is a repository, and the Git folders directly under it that no project uses yet, latest commit first. */
export async function discoverRepos(): Promise<FoundRepo[]> {
  const { projectsRoot } = getSettings()
  if (!projectsRoot) return []
  const entries = await readdir(projectsRoot, { withFileTypes: true }).catch(() => {
    throw new Error(`The folder ${projectsRoot} cannot be read. Choose another projects folder.`)
  })
  const used = listProjects().flatMap((project) => project.repoPath ?? [])
  const inside = entries.filter((entry) => entry.isDirectory()).map(({ name }) => ({ name, path: join(projectsRoot, name) }))
  // People also choose the folder of one project. A drive has no name of its own.
  const folders = [{ name: basename(projectsRoot) || projectsRoot, path: projectsRoot }, ...inside].filter(
    ({ path }) => existsSync(join(path, '.git')) && !used.some((other) => relative(other, path) === ''),
  )
  const found: FoundRepo[] = []
  await fewAtOnce(folders, async (folder) => {
    // A repository Git cannot read is still worth offering; its scan then says what is wrong.
    const commit = await latestCommit(folder.path, false).catch(() => null)
    found.push({ ...folder, lastCommitAt: commit?.at ?? null })
  })
  return found.sort((a, b) => (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0) || a.name.localeCompare(b.name))
}
