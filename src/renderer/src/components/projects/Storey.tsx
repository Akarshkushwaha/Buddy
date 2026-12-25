import { useRef } from 'react'
import type { Task } from '@shared/types'
import { useTick } from '../TaskRow'
import { cx, projectColor } from '../ui'

const Windows = ({ lit }: { lit: boolean }) => (
  <span aria-hidden className="absolute inset-0 flex items-center justify-center gap-2.5">
    {[0, 1].map((n) => (
      <span
        key={n}
        className={cx('h-4 w-3 rounded-[4px_4px_2px_2px] transition-colors', lit ? 'bg-[#ffe9b0]' : 'bg-sheet/70')}
      />
    ))}
  </span>
)

/**
 * A task as one floor of its building: scaffolding while it is open, a painted wall with lit windows when it is done.
 * Rows that follow each other join up into one house.
 */
export function Storey({ task, color }: { task: Task; color: number }) {
  const tick = useTick(task)
  const done = task.status === 'done'
  // Only a floor that is finished in front of the user's eyes drops into place.
  const stood = useRef(done)
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={`${task.title}: done`}
      title={done ? 'Take this floor down again' : 'Done: build this floor'}
      onClick={tick}
      className="group/storey relative z-1 w-14 shrink-0"
    >
      {done ? (
        <span
          className={cx(
            'absolute inset-0 block shadow-[inset_0_-4px_0_rgb(42_24_48/0.22),inset_-7px_0_0_rgb(42_24_48/0.12)]',
            !stood.current && 'animate-[floor-built_420ms_ease-out]',
          )}
          style={{ background: projectColor(color) }}
        >
          <Windows lit />
        </span>
      ) : (
        <>
          <span
            className="absolute inset-x-1 inset-y-0 opacity-0 transition-opacity group-hover/storey:opacity-45 group-focus-visible/storey:opacity-45"
            style={{ background: projectColor(color) }}
          >
            <Windows lit={false} />
          </span>
          <Scaffold />
        </>
      )}
    </button>
  )
}

const Scaffold = () => (
  <span aria-hidden className="absolute inset-0 text-wood">
    <svg className="absolute inset-0 size-full" viewBox="0 0 10 10" preserveAspectRatio="none">
      <path d="M1 9.5 9 .8" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" opacity=".6" />
    </svg>
    <span className="absolute inset-y-0 left-1 w-[3.5px] rounded-full bg-current" />
    <span className="absolute inset-y-0 right-1 w-[3.5px] rounded-full bg-current" />
    <span className="absolute -inset-x-0.5 bottom-0 h-[5px] rounded-sm bg-current" />
  </span>
)

/** What closes the house above: a flag on the scaffolding, or a roof once every floor stands. */
export const Top = ({ color, finished }: { color: number; finished: boolean }) => (
  <svg width="56" height="30" viewBox="0 0 56 30" aria-hidden className="block overflow-visible">
    {finished ? (
      <>
        <path d="M40 4.5h7v13h-7Z" fill="var(--wood)" />
        <path d="M-3 30C8 21 18 11 27.5 2 38 11 48 20.5 59 30Z" fill={projectColor(color)} />
        <path d="M-3 30C8 21 18 11 27.5 2 38 11 48 20.5 59 30Z" fill="#2a1830" opacity=".28" />
      </>
    ) : (
      <>
        <path d="M5.8 30V13M50.2 30V17" stroke="var(--wood)" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M7 5.5c5-3 9 1.5 15-1.2-1.5 3-1.3 5.5.4 8.2-5.7 2.2-10-1.5-15.4 1Z" fill={projectColor(color)} />
        <path d="M5.8 16V4" stroke="var(--wood)" strokeWidth="3" strokeLinecap="round" />
      </>
    )}
  </svg>
)

/** The ground it stands on. */
export const Ground = () => (
  <svg width="84" height="12" viewBox="0 0 84 12" aria-hidden className="-ml-3.5 block">
    <path d="M2 3.5C20 1.5 60 1.3 82 3.2 80 8 74 10.5 62 10.8 44 11.3 24 11.2 14 10 7 9.2 3 7 2 3.5Z" fill="var(--done)" opacity=".55" />
  </svg>
)
