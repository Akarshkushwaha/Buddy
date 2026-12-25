import { X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { call, useAction } from '../../lib/api'
import { navigate } from '../../lib/nav'
import { Button, Dialog, Field, IconButton, TextArea, TextInput } from '../ui'

const blank = { name: '', goal: '', deadline: '', repoPath: '' }

export function NewProject({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [draft, setDraft] = useState(blank)
  const [problem, setProblem] = useState<string | null>(null)
  const set = (patch: Partial<typeof blank>) => {
    setDraft((before) => ({ ...before, ...patch }))
    setProblem(null)
  }
  const close = () => {
    onClose()
    set(blank)
  }
  const [choose, choosing] = useAction(async () => {
    const repoPath = await call('app.pickFolder')
    if (repoPath) set({ repoPath, name: draft.name || (repoPath.split(/[\\/]/).filter(Boolean).at(-1) ?? '') })
  })
  const [save, saving] = useAction(async () => {
    try {
      const { name, goal, deadline, repoPath } = draft
      const project = await call('projects.create', { name, goal, deadline: deadline || null, repoPath: repoPath || null })
      close()
      navigate('projects', project.id)
    } catch (error) {
      setProblem((error as Error).message)
    }
  })
  return (
    <Dialog
      title="New project"
      open={open}
      onClose={close}
      footer={
        <>
          <Button look="ghost" onClick={close}>
            Cancel
          </Button>
          <Button look="solid" type="submit" form="project-form" busy={saving}>
            Add project
          </Button>
        </>
      }
    >
      <form
        id="project-form"
        className="space-y-4"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void save()
        }}
      >
        <Field label="Name" hint={problem && <span role="alert" className="text-late">{problem}</span>}>
          {(id) => (
            <TextInput id={id} autoFocus required value={draft.name} onChange={(event) => set({ name: event.target.value })} />
          )}
        </Field>
        <Field label="Goal" hint="One sentence: what does finished look like?">
          {(id) => <TextArea id={id} value={draft.goal} onChange={(event) => set({ goal: event.target.value })} />}
        </Field>
        <Field label="Deadline" className="w-48">
          {(id) => (
            <TextInput id={id} type="date" value={draft.deadline} onChange={(event) => set({ deadline: event.target.value })} />
          )}
        </Field>
        <div>
          <p className="mb-1 text-sm font-medium">Folder</p>
          <div className="flex items-center gap-2">
            <Button busy={choosing} onClick={() => void choose()}>
              {draft.repoPath ? 'Change' : 'Choose folder'}
            </Button>
            {draft.repoPath ? (
              <>
                <span className="min-w-0 truncate font-mono text-sm text-ink-2" title={draft.repoPath}>
                  {draft.repoPath}
                </span>
                <IconButton icon={X} label="No folder" onClick={() => set({ repoPath: '' })} />
              </>
            ) : (
              <span className="text-sm text-ink-3">To follow commits and forgotten changes</span>
            )}
          </div>
        </div>
      </form>
    </Dialog>
  )
}
