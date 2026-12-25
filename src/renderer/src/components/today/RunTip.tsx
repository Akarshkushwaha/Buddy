import { clockOf, duration } from '@shared/time'
import type { Project } from '@shared/types'
import { cx, projectColor } from '../ui'
import type { Run } from './day'

/** What a run of real work was. Shown while its mark, which needs the class `group/run`, is pointed at or focused. */
export function RunTip({ run, project, className }: { run: Run; project?: Project; className?: string }) {
  const from = Math.round(run.from)
  const to = Math.round(run.to)
  return (
    <span
      role="tooltip"
      className={cx(
        'pointer-events-none absolute z-30 hidden w-max max-w-72 handcut bg-ink px-3 py-2 text-left text-sm text-sheet shadow-float group-hover/run:block group-focus-visible/run:block',
        className,
      )}
    >
      <span className="flex items-center gap-1.5 font-semibold">
        <span
          aria-hidden
          className={cx('h-3 w-1 shrink-0 rounded-full', !project && 'bg-sheet/60')}
          style={{ background: project && projectColor(project.color) }}
        />
        {project?.name ?? 'No project'}
      </span>
      <span className="block">
        {clockOf(from)} to {clockOf(to)}, {duration(to - from)}
      </span>
      <span className="block opacity-80">
        {run.apps
          .slice(0, 3)
          .map(({ app }) => app)
          .join(', ')}
      </span>
    </span>
  )
}
