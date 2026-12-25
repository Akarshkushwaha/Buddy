import { useState } from 'react'
import { duration } from '@shared/time'
import type { TodayView } from '@shared/types'
import { call, useAction } from '../../lib/api'
import { toast } from '../../lib/toast'
import { Button, cx, TextInput } from '../ui'
import { WORTH_SAYING_MIN } from '../world/say'

function names(titles: string[]): string {
  const shown = titles.slice(0, 2).join(', ')
  return titles.length > 2 ? `${shown} and ${titles.length - 2} more` : shown
}

/** One sentence on how the plan is doing, and the place to make or change it. */
export function PlanBar({ view }: { view: TodayView }) {
  const [note, setNote] = useState('')
  const [makePlan, planning] = useAction(async () => {
    const wish = note.trim()
    const plan = await call('plan.make', wish || undefined)
    if (wish && plan.source === 'rules') {
      toast('No AI could be reached, so this plan goes by dates and priority and leaves out your wish.', { tone: 'error' })
    } else setNote('')
  })

  const unplanned = view.unplanned.map((id) => view.tasks[id]!.title)
  const news = view.plan
    ? [
        view.behindMin >= WORTH_SAYING_MIN && `Running ${duration(view.behindMin)} behind.`,
        unplanned.length > 0 && `Not in the plan yet: ${names(unplanned)}.`,
      ].filter(Boolean)
    : []

  return (
    <form
      className="mb-7"
      onSubmit={(event) => {
        event.preventDefault()
        void makePlan()
      }}
    >
      <p role="status" className={cx('mb-2.5 text-pretty', news.length > 0 && !planning ? 'font-semibold' : 'text-ink-2')}>
        {planning
          ? 'Working out your day. This can take up to 20 seconds.'
          : news.length > 0
            ? news.join(' ')
            : (view.plan?.headline ?? 'There is no plan for today yet.')}
      </p>
      <div className="flex gap-2">
        <TextInput
          aria-label="What the plan should consider"
          placeholder="I only have two hours"
          value={note}
          disabled={planning}
          onChange={(event) => setNote(event.target.value)}
          className="min-w-0"
        />
        <Button type="submit" busy={planning}>
          {view.plan ? 'Plan again' : 'Plan my day'}
        </Button>
      </div>
    </form>
  )
}
