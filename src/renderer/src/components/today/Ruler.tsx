import { CornerDownRight, Play } from 'lucide-react'
import { clockOf, duration, minutesOf } from '@shared/time'
import type { ActivitySpan, Clock, PlanBlock, Project, Task, TodayView } from '@shared/types'
import { useAction } from '../../lib/api'
import { EventPin } from '../sheet/drawings'
import { openTask } from '../TaskDialog'
import { TaskCheck } from '../TaskRow'
import { cx, IconButton, projectColor, ProjectTag } from '../ui'
import { moveToTomorrow, start } from './actions'
import { minuteOf, type Run, type Stretch, toRuns, toStretches } from './day'
import { RunTip } from './RunTip'

type Projects = Map<number, Project>

/** So far below the start of a stretch, in pixels, the tag with the time leaves its label free. */
const TAG_ROOM = 36

/** Shorter gaps are breaks, and shorter blocks fit on one line. */
const SHORT = 30

/**
 * Pixels for a stretch. Work ahead is drawn to scale as far as its words allow. What is over and what
 * is free takes less room, and the marks on the ruler move closer together to show it.
 */
function heightOf({ from, to, block }: Stretch, over: boolean): number {
  const minutes = to - from
  if (block) return over ? Math.max(30, Math.min(minutes * 0.5, 60)) : Math.max(minutes < SHORT ? 32 : 54, minutes)
  if (over) return Math.min(minutes * 0.35, 90)
  return minutes < SHORT ? Math.max(6, minutes * 0.6) : Math.max(36, Math.min(minutes * 0.4, 72))
}

/** A wooden ruler along the day: a mark every half hour, and painted on it what really happened. */
function Edge({ stretch: { from, to }, runs, projects, first }: { stretch: Stretch; runs: Run[]; projects: Projects; first: boolean }) {
  if (to === from) return <span />
  const place = (start: number, end: number) => ({
    top: `${((start - from) / (to - from)) * 100}%`,
    bottom: `${((to - end) / (to - from)) * 100}%`,
  })
  const marks: number[] = []
  for (let minute = Math.ceil(from / 30) * 30; minute < to; minute += 30) marks.push(minute)
  return (
    <span className={cx('relative bg-wood/35', first && 'rounded-t-md')}>
      {marks.map((minute) => (
        <span
          key={minute}
          className={cx('absolute left-0 h-[1.5px] bg-ink-2', minute % 60 === 0 ? 'w-3' : 'w-1.5 opacity-60')}
          style={{ top: place(minute, to).top }}
        />
      ))}
      {runs
        .filter((run) => run.from < to && run.to > from)
        .map((run) => {
          const project = projects.get(run.projectId ?? -1)
          return (
            <span
              key={run.from}
              // Wider than the paint itself, so it is easy to point at.
              className="group/run absolute right-0 z-20 w-4"
              style={place(Math.max(run.from, from), Math.min(run.to, to))}
            >
              <span
                className={cx('absolute top-0 right-1 left-0.5 rounded-[2px] group-hover/run:opacity-75', !project && 'bg-ink-3/50')}
                style={{ background: project && projectColor(project.color), bottom: run.to <= to ? 1 : 0 }}
              />
              <RunTip run={run} project={project} className="top-1/2 left-full ml-1 -translate-y-1/2" />
            </span>
          )
        })}
    </span>
  )
}

function Block({ block, task, project, today, over, atNow }: {
  block: PlanBlock
  task: Task
  project?: Project
  today: string
  over: boolean
  atNow: boolean
}) {
  const [run] = useAction((work: () => Promise<unknown>) => work())
  const done = task.status === 'done'
  const minutes = minutesOf(block.end) - minutesOf(block.start)
  const oneLine = over || done || minutes < SHORT
  return (
    <div className="flex min-w-0 items-start gap-2.5 pt-1 pb-2 pl-3">
      <span className="flex h-[1.4rem] shrink-0 items-center">
        {task.kind === 'event' ? <EventPin size={20} /> : <TaskCheck task={task} size={20} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-3">
          <button
            type="button"
            title={task.title}
            onClick={() => openTask(task)}
            className={cx(
              'min-w-0 text-left leading-snug underline-offset-3 wrap-anywhere hover:underline',
              done || over ? 'truncate text-ink-3' : 'line-clamp-2 font-semibold',
            )}
          >
            {task.title}
          </button>
          <span className="ml-auto shrink-0 text-sm text-ink-3">{block.fixed ? `to ${block.end}` : duration(minutes)}</span>
        </div>
        {!oneLine && (
          <p className="mt-0.5 line-clamp-2 text-sm text-ink-3" title={block.reason}>
            {project && (
              <span className="mr-2.5 inline-flex max-w-full align-bottom">
                <ProjectTag project={project} />
              </span>
            )}
            {block.reason}
          </p>
        )}
      </div>
      {!done && task.kind === 'task' && !atNow && (
        <span className="pointer-events-none absolute top-0 right-0 flex bg-linear-to-r from-transparent to-sheet to-25% pl-7 opacity-0 transition-opacity group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100 group-hover/row:pointer-events-auto group-hover/row:opacity-100">
          <IconButton icon={Play} label={`Start now: ${task.title}`} onClick={() => void run(() => start(task))} />
          <IconButton icon={CornerDownRight} label={`Not today: ${task.title}`} onClick={() => void run(() => moveToTomorrow(task, today))} />
        </span>
      )}
    </div>
  )
}

/** A tag with the time hangs on the ruler. Its line runs across free time, but stops short of words. */
const NowLine = ({ now, top, inBlock }: { now: number; top: number; inBlock?: boolean }) => (
  <span className="pointer-events-none absolute right-0 left-0 z-10" style={{ top: `min(${top * 100}%, 100% - 6px)` }}>
    <span className={cx('absolute left-11 h-[2.5px] -translate-y-1/2 rounded-full bg-marigold-deep', inBlock ? 'w-8.5' : 'right-0')} />
    <span className="sign absolute -left-1.5 -translate-y-1/2 rounded-md bg-marigold px-1.5 text-sm leading-5 text-on-marigold">
      <span className="sr-only">Now </span>
      {clockOf(now)}
    </span>
  </span>
)

/** The whole day on one time axis: the plan, what really happened beside it, and where now is. */
export function Ruler({ view, projects, spans, dayEnd }: {
  view: TodayView
  projects: Projects
  spans: ActivitySpan[]
  dayEnd: Clock
}) {
  const now = Math.floor(minuteOf(view.now, view.day))
  const blocks = view.plan?.blocks ?? []
  const runs = toRuns(spans, view.day)
  const starts = [now, ...blocks.map((block) => minutesOf(block.start)), ...runs.map((run) => Math.floor(run.from))]
  const until = Math.max(now, minutesOf(dayEnd))
  const stretches = toStretches(blocks, Math.min(...starts), until, now)
  return (
    <ol>
      {stretches.map((stretch, index) => {
        const { from, to, block } = stretch
        const task = block && view.tasks[block.taskId]!
        const over = to <= now
        const atNow = from <= now && now < to
        const free = !block && !over && to - from >= SHORT
        return (
          <li
            key={block ? `block-${block.taskId}-${block.start}` : `gap-${from}`}
            className="group/row relative grid grid-cols-[3rem_1.75rem_minmax(0,1fr)]"
            style={{ minHeight: heightOf(stretch, over) }}
          >
            <span className={cx('text-sm tabular-nums', block ? 'pt-[5px]' : '-mt-0.5', over || !block ? 'text-ink-3' : 'font-semibold text-ink-2')}>
              {/* The tag with the time is there already. */}
              {atNow && ((now - from) / (to - from)) * heightOf(stretch, over) < TAG_ROOM ? '' : block ? block.start : (free || index === 0) && clockOf(from)}
            </span>
            <Edge stretch={stretch} runs={runs} projects={projects} first={index === 0} />
            {task && block ? (
              <Block
                block={block}
                task={task}
                project={projects.get(task.projectId ?? -1)}
                today={view.day}
                over={over}
                atNow={atNow}
              />
            ) : (
              free && (
                <span className="self-center pl-3 text-sm text-ink-3">
                  Free for {duration(to - from)}
                </span>
              )
            )}
            {atNow && <NowLine now={now} top={(now - from) / (to - from)} inBlock={block !== null} />}
          </li>
        )
      })}
      <li className="relative grid min-h-7 grid-cols-[3rem_1.75rem_minmax(0,1fr)] text-sm text-ink-3">
        {until === now ? (
          <NowLine now={now} top={0} />
        ) : (
          <>
            <span className="tabular-nums">{dayEnd}</span>
            <span className="mb-1 rounded-b-md bg-wood/35" />
            <span className="pl-3">End of your day</span>
          </>
        )}
      </li>
    </ol>
  )
}
