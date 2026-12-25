import { call, useAction } from '../../lib/api'
import { Button } from '../ui'

/** The folder that holds the user's repositories, and a way to choose another. */
export function ProjectsFolder({ root }: { root: string | null }) {
  const [choose, choosing] = useAction(async () => {
    const projectsRoot = await call('app.pickFolder')
    if (projectsRoot) await call('settings.set', { projectsRoot })
  })
  return (
    <div className="flex items-center gap-3">
      <Button busy={choosing} onClick={() => void choose()}>
        {root ? 'Change' : 'Choose folder'}
      </Button>
      <span className="min-w-0 truncate text-sm text-ink-2" title={root ?? undefined}>
        {root ?? 'No folder yet'}
      </span>
    </div>
  )
}
