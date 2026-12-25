import type { Project, ProjectOverview } from '@shared/types'
import { call, useAction } from '../../lib/api'
import { navigate } from '../../lib/nav'
import { toast } from '../../lib/toast'
import { Button, Dialog } from '../ui'

export function RemoveProject({
  project,
  open,
  onClose,
  onPause,
}: {
  project: ProjectOverview
  open: boolean
  onClose: () => void
  onPause: () => Promise<Project | undefined>
}) {
  const [remove, removing] = useAction(async () => {
    await call('projects.remove', project.id)
    navigate('projects')
    toast(`Removed ${project.name}. Its tasks and notes are still there.`)
  })
  return (
    <Dialog
      title={`Remove ${project.name}?`}
      open={open}
      onClose={onClose}
      footer={
        <>
          <Button look="danger" className="mr-auto" busy={removing} onClick={() => void remove()}>
            Remove project
          </Button>
          <Button look="ghost" onClick={onClose}>
            Cancel
          </Button>
          {project.status === 'active' && (
            <Button
              look="solid"
              onClick={() => {
                onClose()
                void onPause()
              }}
            >
              Pause it instead
            </Button>
          )}
        </>
      }
    >
      <p>Its tasks and notes are kept, without a project. The folder on your computer is not touched.</p>
      {project.status === 'active' && (
        <p className="mt-3 text-ink-2">
          If it only has to wait, pause it: Buddy leaves it out of your day until you pick it up again, and nothing is lost.
        </p>
      )}
    </Dialog>
  )
}
