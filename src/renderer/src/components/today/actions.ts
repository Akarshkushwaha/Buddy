import { addDays } from '@shared/time'
import type { Day, Task } from '@shared/types'
import { call } from '../../lib/api'
import { toast } from '../../lib/toast'

/** The Undo button of a toast. A failed undo says so. */
export const undo = (work: () => Promise<unknown>) => ({
  label: 'Undo',
  run: () => void work().catch((error: Error) => toast(error.message, { tone: 'error' })),
})

export const start = (task: Task) => call('tasks.update', task.id, { status: 'doing' })
export const stop = (task: Task) => call('tasks.update', task.id, { status: 'todo' })

/** Puts a task behind everything else that is planned today. */
export async function doLater(task: Task): Promise<void> {
  // A running task stays the current one wherever it is in the plan.
  if (task.status === 'doing') await stop(task)
  await call('plan.later', task.id)
  const { plan } = await call('today.get')
  const block = plan?.blocks.find((entry) => entry.taskId === task.id)
  toast(block ? `Moved to ${block.start}: ${task.title}` : `No room left today for ${task.title}`)
}

export async function moveToTomorrow(task: Task, today: Day): Promise<void> {
  await call('tasks.update', task.id, { dueDate: addDays(today, 1), status: 'todo' })
  const { id, dueDate, status } = task
  toast(`Moved to tomorrow: ${task.title}`, { action: undo(() => call('tasks.update', id, { dueDate, status })) })
}
