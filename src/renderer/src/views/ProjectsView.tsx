import { useState } from 'react'
import { toDay } from '@shared/time'
import { AddFromFolder } from '../components/projects/AddFromFolder'
import { Fold } from '../components/projects/Fold'
import { NewProject } from '../components/projects/NewProject'
import { ProjectDetail } from '../components/projects/ProjectDetail'
import { ProjectRow } from '../components/projects/ProjectRow'
import { Page } from '../components/sheet/Sheet'
import { Button, Empty } from '../components/ui'
import { useNow, useQuery } from '../lib/api'

/** Every house in the town, or one of them with all its floors. */
export function ProjectsView({ id }: { id?: number }) {
  const now = useNow()
  const { data: projects, error } = useQuery('projects.list', [], ['projects', 'tasks'])
  const open = useQuery('tasks.list', [], ['tasks']).data
  const [dialog, setDialog] = useState<'new' | 'folder' | null>(null)
  if (error) return <Page title="Projects">{<p className="text-late">{error}</p>}</Page>
  if (!projects || !open) return null

  const project = projects.find((candidate) => candidate.id === id)
  if (project) return <ProjectDetail key={project.id} project={project} />

  const active = projects.filter((candidate) => candidate.status === 'active')
  const resting = projects.filter((candidate) => candidate.status !== 'active')
  const row = (candidate: (typeof projects)[number]) => (
    <ProjectRow
      key={candidate.id}
      project={candidate}
      unestimated={
        open.filter((task) => task.projectId === candidate.id && task.kind === 'task' && !task.estimateMin).length
      }
      today={toDay(now)}
      now={now}
    />
  )
  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button look="solid" onClick={() => setDialog('new')}>
        New project
      </Button>
      <Button onClick={() => setDialog('folder')}>Add from folder</Button>
    </div>
  )
  return (
    <Page title="Projects">
      {projects.length === 0 && (
        <Empty title="Nothing but grass out there" action={actions}>
          Every project becomes a house: a repository you work on, or anything else with a goal, such as a thesis or a client.
        </Empty>
      )}
      {active.length > 0 && <ul>{active.map(row)}</ul>}
      {projects.length > 0 && active.length === 0 && (
        <Empty title="Nothing is being built">Every project is paused or finished. Open one below to pick it up again.</Empty>
      )}
      {projects.length > 0 && <div className="mt-6">{actions}</div>}
      {resting.length > 0 && (
        <Fold title={`Paused and finished (${resting.length})`}>
          <ul>{resting.map(row)}</ul>
        </Fold>
      )}
      <NewProject open={dialog === 'new'} onClose={() => setDialog(null)} />
      <AddFromFolder open={dialog === 'folder'} onClose={() => setDialog(null)} />
    </Page>
  )
}
