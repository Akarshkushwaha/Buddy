import { lazy, Suspense, useMemo } from 'react'
import type { FoundRepo, ProjectOverview } from '@shared/types'
import { useHour } from '../../lib/light'
import { useWidth } from '../../lib/useWidth'
import { Sky } from './Sky'

const Town = lazy(() => import('../../town').then((module) => ({ default: module.Town })))

/** A house for a folder that is not a project yet. Its size follows the length of the name, so they are not all alike. */
function imagined({ name, path }: FoundRepo, index: number): ProjectOverview {
  const floors = 2 + (name.length % 4)
  return {
    id: -1 - index, name, goal: '', status: 'active', deadline: null, repoPath: path, color: index % 8, createdAt: 0, updatedAt: 0,
    tasksTotal: floors, tasksDone: floors - 1, tasksOpen: 1, tasksLate: 0, minutesLeft: 0, nextTask: null, git: null, quietDays: 0,
  }
}

const nothing = () => {}

/** The empty land of the first meeting. Every chosen folder rises on it as a house. */
export function Plot({ chosen, projects }: { chosen: FoundRepo[]; projects: ProjectOverview[] }) {
  const hour = useHour()
  const width = useWidth()
  const houses = useMemo(() => [...projects, ...chosen.map(imagined)], [projects, chosen])
  return (
    <>
      <Sky />
      <Suspense>
        <Town
          projects={houses}
          tasks={[]}
          today={null}
          hour={hour}
          focus={null}
          // Buddy and his question stand at the left, so the land moves to the right.
          inset={-0.6 * width}
          buddy={false}
          onOpenProject={nothing}
          onOpenTask={nothing}
          onBackground={nothing}
        />
      </Suspense>
    </>
  )
}
