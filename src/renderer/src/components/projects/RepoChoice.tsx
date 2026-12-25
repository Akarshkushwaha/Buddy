import { useEffect } from 'react'
import type { FoundRepo, Ms } from '@shared/types'
import { call, useNow, useQuery } from '../../lib/api'
import { toast } from '../../lib/toast'
import { ProjectsFolder } from '../settings/ProjectsFolder'
import { ago, plural } from './words'

/** Adds the repositories as projects and says what happened, name clashes included. */
export async function addRepos(repos: FoundRepo[]): Promise<void> {
  const failed: string[] = []
  for (const { name, path } of repos) {
    await call('projects.create', { name, repoPath: path }).catch((error: Error) => failed.push(error.message))
  }
  const added = repos.length - failed.length
  if (added > 0) toast(`Added ${plural(added, 'project')}`)
  if (failed.length > 0) toast(failed.join(' '), { tone: 'error' })
}

/** The Git folders in the projects folder, or that folder itself, that are not in Buddy yet, to tick. */
export function RepoChoice(props: {
  picked: FoundRepo[]
  onPick: (repos: FoundRepo[]) => void
  /** Folders with a commit after this moment start out ticked. */
  tickSince?: Ms
}) {
  const settings = useQuery('settings.get', [], ['settings']).data
  if (!settings) return null
  const root = settings.projectsRoot
  return (
    <>
      <ProjectsFolder root={root} />
      {root && <Found key={root} root={root} {...props} />}
    </>
  )
}

function Found({ root, picked, onPick, tickSince = Infinity }: Parameters<typeof RepoChoice>[0] & { root: string }) {
  const now = useNow()
  const { data: repos, error } = useQuery('projects.discover', [], [])
  useEffect(() => {
    // Whoever chose the folder of one project wants that project.
    const only = repos?.length === 1 && repos[0]!.path === root
    if (repos) onPick(only ? repos : repos.filter((repo) => repo.lastCommitAt !== null && repo.lastCommitAt > tickSince))
    // Only when the list arrives; after that the ticks belong to the user.
  }, [repos])
  if (error) return <p className="mt-4 text-late">{error}</p>
  if (!repos) return <p className="mt-4 text-ink-2">Looking for Git folders in {root}</p>
  if (repos.length === 0) {
    return (
      <p className="mt-4 text-ink-2">
        No new Git folders here. Choose another folder, or add a project without Git with “New project”.
      </p>
    )
  }
  return (
    <ul aria-label="Git folders" className="mt-3 divide-y divide-line border-y border-line">
      {repos.map((repo) => {
        const ticked = picked.some((other) => other.path === repo.path)
        return (
          <li key={repo.path}>
            <label className="flex items-center gap-3 px-1 py-2 hover:bg-wash/60">
              <input
                type="checkbox"
                checked={ticked}
                onChange={() => onPick(ticked ? picked.filter((other) => other.path !== repo.path) : [...picked, repo])}
                className="size-4 shrink-0 accent-accent"
              />
              <span className="min-w-0 flex-1 truncate" title={repo.path}>
                {repo.name}
              </span>
              <span className="shrink-0 text-sm text-ink-3">
                {repo.lastCommitAt ? `Last commit ${ago(repo.lastCommitAt, now)}` : 'No commits'}
              </span>
            </label>
          </li>
        )
      })}
    </ul>
  )
}
