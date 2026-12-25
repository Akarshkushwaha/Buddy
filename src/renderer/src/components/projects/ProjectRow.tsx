import type { Day, Ms, ProjectOverview } from '@shared/types'
import { navigate } from '../../lib/nav'
import { cx, projectColor } from '../ui'
import { ago, dueWords, outlook, plural } from './words'

const QUIET_AFTER_DAYS = 7
const TALLEST = 5
const FLOOR = 13

/** The project's house as it stands in the town: built floors painted, open ones in scaffolding. */
function SmallHouse({ project }: { project: ProjectOverview }) {
  const { tasksDone, tasksTotal, color, status } = project
  const floors = Math.min(TALLEST, Math.max(2, tasksTotal))
  const finished = tasksTotal > 0 && tasksDone === tasksTotal
  // Never looks finished, or untouched, when it is not.
  const built = finished ? floors : tasksDone === 0 ? 0 : Math.min(floors - 1, Math.ceil((tasksDone / tasksTotal) * floors))
  const height = floors * FLOOR + 14
  const ground = height - 3
  return (
    <svg width="50" height={height} viewBox={`0 0 50 ${height}`} aria-hidden className={cx('mb-1 shrink-0 overflow-visible', status !== 'active' && 'opacity-60')}>
      <path d={`M0 ${ground + 1}c14-2 36-2 50 0`} stroke="var(--done)" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".55" />
      {Array.from({ length: floors }, (_, n) => {
        const y = ground - (n + 1) * FLOOR
        return n < built ? (
          <g key={n}>
            <path d={`M8 ${y}h34v${FLOOR}H8Z`} fill={projectColor(color)} />
            <path d={`M8 ${y + FLOOR - 2}h34v2H8ZM37 ${y}h5v${FLOOR}h-5Z`} fill="#2a1830" opacity=".2" />
            <path d={`M14 ${y + 3}h5.5v6H14Zm12 0h5.5v6H26Z`} fill="#ffe9b0" />
          </g>
        ) : (
          <g key={n} stroke="var(--wood)" strokeLinecap="round">
            <path d={`M10 ${y + FLOOR}v-${FLOOR}M40 ${y + FLOOR}v-${FLOOR}M7 ${y + FLOOR - 1}h36`} strokeWidth="2.4" />
            <path d={`M11 ${y + FLOOR - 2}L39 ${y + 1}`} strokeWidth="1.3" opacity=".6" />
          </g>
        )
      })}
      {finished && (
        <>
          <path d={`M4 ${ground - floors * FLOOR}l21-10.5 21 10.5Z`} fill={projectColor(color)} />
          <path d={`M4 ${ground - floors * FLOOR}l21-10.5 21 10.5Z`} fill="#2a1830" opacity=".28" />
        </>
      )}
    </svg>
  )
}

export function ProjectRow({ project, unestimated, today, now }: {
  project: ProjectOverview
  /** Open tasks without an estimate. */
  unestimated: number
  today: Day
  now: Ms
}) {
  const { status, deadline, nextTask, tasksTotal, tasksDone, tasksOpen, tasksLate, git, quietDays } = project
  const active = status === 'active'
  const look = active && deadline ? outlook(project, unestimated, deadline, today) : null
  const facts = [
    status === 'paused' && 'Paused',
    status === 'done' && 'Finished',
    tasksTotal > 0 && (tasksOpen === 0 ? 'Every floor stands' : `${tasksDone} built, ${tasksOpen} to go`),
    active && deadline && dueWords(deadline, today),
    git && git.uncommitted > 0 && `${plural(git.uncommitted, 'file')} not committed`,
    active && quietDays < QUIET_AFTER_DAYS && git?.lastCommitAt && `Last commit ${ago(git.lastCommitAt, now)}`,
  ].filter(Boolean)
  const worries = [
    active && quietDays >= QUIET_AFTER_DAYS && `Nobody here for ${quietDays} days`,
    tasksLate > 0 && `${plural(tasksLate, 'task')} late`,
    look && look.tone !== 'fine' && look.text,
    git?.error && 'The folder could not be read',
  ].filter(Boolean)
  return (
    <li>
      <button type="button" onClick={() => navigate('projects', project.id)} className="group/project flex w-full items-end gap-4 border-b border-line py-3.5 text-left">
        <SmallHouse project={project} />
        <span className="min-w-0 flex-1">
          <span className="voice line-clamp-2 text-lg leading-tight wrap-anywhere group-hover/project:underline">{project.name}</span>
          <span className="mt-0.5 block truncate text-ink-2">{nextTask ? `Next: ${nextTask.title}` : tasksTotal === 0 ? 'No tasks yet' : 'Nothing left to do'}</span>
          <span className="block text-sm text-ink-3">{facts.map((fact) => `${fact}. `)}</span>
          {worries.length > 0 && <span className="block text-sm font-semibold text-late">{worries.map((worry) => `${worry}. `)}</span>}
        </span>
      </button>
    </li>
  )
}
