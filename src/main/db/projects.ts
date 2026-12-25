import { daysBetween, toDay } from '@shared/time'
import type { GitState, Ms, Project, ProjectInput, ProjectOverview } from '@shared/types'
import { changed } from '../bus'
import { all, insert, one, run, transaction, update } from './index'
import { listTasks } from './tasks'

const FIELDS = 'id, name, goal, status, deadline, repoPath, color, createdAt, updatedAt'
const COLORS = 8

export function getProject(id: number): Project {
  const project = one<Project>(`SELECT ${FIELDS} FROM projects WHERE id = ?`, id)
  if (!project) throw new Error('That project no longer exists.')
  return project
}

/** Active projects first, then by deadline. */
export const listProjects = (): Project[] =>
  all<Project>(
    `SELECT ${FIELDS} FROM projects
     ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, deadline IS NULL, deadline, name`,
  )

export const findProject = (name: string): Project | null =>
  one<Project>(`SELECT ${FIELDS} FROM projects WHERE name = ?`, name.trim())

function cleanName(name: string, ownId?: number): string {
  const clean = name.trim()
  if (!clean) throw new Error('Give the project a name first.')
  const existing = findProject(clean)
  if (existing && existing.id !== ownId) throw new Error(`You already have a project called ${existing.name}.`)
  return clean
}

export function createProject(input: ProjectInput, now: Ms = Date.now()): Project {
  const used = all<{ color: number }>(`SELECT color FROM projects WHERE status <> 'done'`).map((row) => row.color)
  const free = Array.from({ length: COLORS }, (_, slot) => slot).find((slot) => !used.includes(slot))
  const id = insert('projects', {
    name: cleanName(input.name),
    goal: input.goal?.trim() ?? '',
    status: input.status ?? 'active',
    deadline: input.deadline ?? null,
    repoPath: input.repoPath ?? null,
    color: free ?? used.length % COLORS,
    createdAt: now,
    updatedAt: now,
  })
  changed('projects')
  return getProject(id)
}

export function updateProject(id: number, patch: Partial<ProjectInput>, now: Ms = Date.now()): Project {
  return transaction(() => {
    const before = getProject(id)
    update('projects', id, {
      name: patch.name === undefined ? undefined : cleanName(patch.name, id),
      goal: patch.goal?.trim(),
      status: patch.status,
      deadline: patch.deadline,
      repoPath: patch.repoPath,
      updatedAt: now,
    })
    if (patch.repoPath !== undefined && patch.repoPath !== before.repoPath) {
      run('DELETE FROM gitStates WHERE projectId = ?', id)
    }
    changed('projects')
    return getProject(id)
  })
}

export function removeProject(id: number): void {
  run('DELETE FROM projects WHERE id = ?', id)
  changed('projects', 'tasks', 'notes')
}

export function saveGitState(projectId: number, state: GitState): void {
  run('DELETE FROM gitStates WHERE projectId = ?', projectId)
  insert('gitStates', { projectId, ...state })
  changed('projects')
}

export function getOverview(id: number, now: Ms = Date.now()): ProjectOverview {
  const project = getProject(id)
  const today = toDay(now)
  const counts = one<{ total: number; done: number; late: number; minutes: number }>(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(status = 'done'), 0) AS done,
            COALESCE(SUM(status IN ('todo', 'doing') AND dueDate < ?), 0) AS late,
            COALESCE(SUM(CASE WHEN status IN ('todo', 'doing') THEN estimateMin END), 0) AS minutes
     FROM tasks WHERE projectId = ? AND kind = 'task' AND status <> 'dropped'`,
    today,
    id,
  )!
  const git = one<GitState>(
    `SELECT branch, lastCommitAt, lastCommitMessage, commits7d, uncommitted, scannedAt, error FROM gitStates WHERE projectId = ?`,
    id,
  )
  const { at: lastTouch } = one<{ at: Ms | null }>(
    `SELECT MAX(at) AS at FROM (
       SELECT MAX(completedAt) AS at FROM tasks WHERE projectId = ?1 AND kind = 'task'
       UNION ALL SELECT MAX(endedAt) FROM spans WHERE projectId = ?1
       UNION ALL SELECT lastCommitAt FROM gitStates WHERE projectId = ?1)`,
    id,
  )!
  const next = listTasks({ projectId: id }).find((task) => task.kind === 'task')
  return {
    ...project,
    tasksTotal: counts.total,
    tasksDone: counts.done,
    tasksOpen: counts.total - counts.done,
    tasksLate: counts.late,
    minutesLeft: counts.minutes,
    nextTask: next ? { id: next.id, title: next.title, dueDate: next.dueDate } : null,
    git,
    quietDays: Math.max(0, daysBetween(toDay(lastTouch ?? project.createdAt), today)),
  }
}

export const listOverviews = (now: Ms = Date.now()): ProjectOverview[] =>
  listProjects().map((project) => getOverview(project.id, now))
