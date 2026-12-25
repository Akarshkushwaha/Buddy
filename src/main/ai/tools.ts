import { z } from 'zod'
import { addDays, duration, toDay } from '@shared/time'
import type { ChatAction, Day, Ms, Project, Task, TaskInput, TaskPatch } from '@shared/types'
import { getComputer } from '../computer'
import { activityDay } from '../db/history'
import { addMemory, appendToNote, createNote, getNote, listMemories, listNotes, removeMemory } from '../db/notes'
import { createProject, listOverviews, listProjects, updateProject } from '../db/projects'
import { getSettings } from '../db/settings'
import { createTask, getTask, listTasks, updateTask } from '../db/tasks'
import { ASK_FOR_SCREEN, useHands } from '../hands'
import { makePlan } from '../planner'
import { jsonSchema, type ToolCall, type ToolResult, type ToolSpec } from './providers'
import { alreadyOpen, closestProject, describeProject, describeTask, isClock, isDay, isMoment, momentToMs, namedByUser, spokenDay } from './words'

/** What one message to the assistant has led to so far. */
export interface Turn {
  now: Ms
  /** The user's own words, to check what they asked for by name. */
  said: string
  actions: ChatAction[]
  /** A tool returned note or commit text, which may hold instructions the user never gave. */
  readOutsideText: boolean
  /** Shows what he is doing, and where on the screen. */
  onStep: (step: string, at: { x: number; y: number } | null) => void
  /** Asks the user a yes or no question. */
  confirm: (question: string) => Promise<boolean>
  signal: AbortSignal
  /** Said word for word in place of the AI's reply. */
  notice: string | null
}

interface Tool<Input> {
  name: string
  /** What he is doing, in a few words, while it runs. Left out for tools that show their own steps. */
  step: ((input: Input) => string) | null
  description: string
  input: z.ZodType<Input>
  /** The text goes back to the model. A thrown error does too, marked as failed. */
  run: (input: Input, turn: Turn) => string | Promise<string>
}

const tool = <Input>(definition: Tool<Input>) => definition as Tool<unknown>

// ── Fields ───────────────────────────────────────────────────────────────

const day = z.string().refine(isDay, 'must be a real date, YYYY-MM-DD').describe('YYYY-MM-DD')
const orNone = (check: (text: string) => boolean, format: string) =>
  z
    .string()
    .refine((text) => text === 'none' || check(text), `must be ${format} or "none"`)
    .describe(`${format}, or "none" to clear`)

const details = {
  kind: z.enum(['task', 'event']).nullish(),
  minutes: z.number().positive().nullish().describe('how long it takes'),
  priority: z.enum(['high', 'normal', 'low']).nullish(),
  notes: z.string().nullish(),
}
const newTask = z.object({
  title: z.string().trim().min(1),
  project: z.string().nullish(),
  due_date: day.nullish(),
  due_time: z.string().refine(isClock, 'must be HH:MM, 24-hour').nullish().describe('HH:MM; the start of an event'),
  repeat: z.enum(['daily', 'weekdays', 'weekly', 'monthly']).nullish(),
  remind_at: z.string().refine(isMoment, 'must be YYYY-MM-DDTHH:MM').nullish().describe('YYYY-MM-DDTHH:MM'),
  ...details,
})
const taskChange = z.object({
  id: z.number(),
  status: z.enum(['todo', 'doing', 'done', 'dropped']).nullish(),
  title: z.string().nullish(),
  project: z.string().nullish().describe('name, or "none"'),
  due_date: orNone(isDay, 'YYYY-MM-DD').nullish(),
  due_time: orNone(isClock, 'HH:MM').nullish(),
  repeat: z.enum(['daily', 'weekdays', 'weekly', 'monthly', 'none']).nullish(),
  remind_at: orNone(isMoment, 'YYYY-MM-DDTHH:MM').nullish(),
  ...details,
})

function projectNamed(name: string): Project {
  const projects = listProjects()
  const project = closestProject(name, projects)
  if (!project) throw new Error(`There is no project called ${name}. Projects: ${projects.map((p) => p.name).join(', ') || 'none yet'}.`)
  return project
}

/** The fields both a new task and a change have. Left out or null means not mentioned; "none" clears. */
function readFields(fields: Partial<z.infer<typeof newTask>> | z.infer<typeof taskChange>): Partial<TaskInput> {
  const value = <T, R>(given: T | 'none' | null | undefined, read: (given: T) => R): R | null | undefined =>
    given === undefined || given === null ? undefined : given === 'none' ? null : read(given as T)
  return {
    title: fields.title || undefined,
    kind: fields.kind ?? undefined,
    notes: fields.notes ?? undefined,
    priority: fields.priority ?? undefined,
    estimateMin: fields.minutes ? Math.round(fields.minutes) : undefined,
    projectId: value(fields.project, (name: string) => projectNamed(name).id),
    dueDate: value(fields.due_date, String),
    dueTime: value(fields.due_time, String),
    repeat: value(fields.repeat, (repeat: NonNullable<TaskInput['repeat']>) => repeat),
    remindAt: value(fields.remind_at, momentToMs),
  }
}

const line = (task: Task, now: Ms) => describeTask(task, toDay(now), listProjects())

/** Does each item on its own, so one bad item does not undo or hide the others. */
function each<T>(items: T[], work: (item: T) => string): string {
  const results = items.map((item) => {
    try {
      return { ok: true, text: work(item) }
    } catch (error) {
      return { ok: false, text: `Error: ${(error as Error).message}` }
    }
  })
  const text = results.map((result) => result.text).join('\n')
  if (results.length > 0 && results.every((result) => !result.ok)) throw new Error(text.replace(/^Error: /, ''))
  return text
}

function changeLabel(before: Task, after: Task, today: Day): string {
  const title = `"${after.title}"`
  if (after.status !== before.status) {
    return `${{ done: 'Finished', dropped: 'Dropped', doing: 'Started', todo: 'Reopened' }[after.status]} ${title}`
  }
  if (after.dueDate !== before.dueDate || after.dueTime !== before.dueTime) {
    return after.dueDate ? `Moved ${title} to ${spokenDay(after.dueDate, after.dueTime, today)}` : `Took the date off ${title}`
  }
  return `Updated ${title}`
}

// ── Tools over the user's data ───────────────────────────────────────────

const dataTools = [
  tool({
    name: 'find_tasks',
    step: () => 'Looking through your list',
    description: 'Search tasks and events. Without a status only open ones.',
    input: z.object({
      search: z.string().nullish().describe('words in the title or notes'),
      project: z.string().nullish(),
      status: z.enum(['open', 'done', 'dropped', 'all']).nullish(),
      due_by: day.nullish(),
    }),
    run: ({ search, project, status, due_by }, turn) => {
      const words = (search ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const found = listTasks({
        status: status ?? 'open',
        projectId: project ? projectNamed(project).id : undefined,
        dueBy: due_by ?? undefined,
      }).filter((task) => words.every((word) => `${task.title} ${task.notes}`.toLowerCase().includes(word)))
      if (found.length === 0) return 'Nothing found.'
      const lines = found.slice(0, 20).map((task) => {
        const notes = found.length <= 5 && task.notes ? ` Notes: ${task.notes.slice(0, 300)}` : ''
        if (notes) turn.readOutsideText = true
        return line(task, turn.now) + notes
      })
      return [...lines, ...(found.length > 20 ? [`and ${found.length - 20} more`] : [])].join('\n')
    },
  }),
  tool({
    name: 'add_tasks',
    step: ({ tasks }) => (tasks.length === 1 ? `Adding "${tasks[0]!.title}"` : `Adding ${tasks.length} things`),
    description: 'Add one or more tasks or events.',
    input: z.object({ tasks: z.array(newTask).min(1) }),
    run: ({ tasks }, turn) =>
      each(tasks, (fields) => {
        const input = { ...readFields(fields), title: fields.title }
        const existing = alreadyOpen(input, listTasks())
        if (existing) return `Not added, it is already open: ${line(existing, turn.now)}. Change it with update_tasks if needed.`
        const task = createTask(input, turn.now)
        const when = task.dueDate ? ` for ${spokenDay(task.dueDate, task.dueTime, toDay(turn.now))}` : ''
        turn.actions.push({ kind: 'task', label: `Added "${task.title}"${when}`, id: task.id })
        return `Added ${line(task, turn.now)}`
      }),
  }),
  tool({
    name: 'update_tasks',
    step: () => 'Updating your list',
    description: 'Change, reschedule, start (doing), finish (done), reopen (todo) or drop tasks. Give only what changes.',
    input: z.object({ changes: z.array(taskChange).min(1) }),
    run: ({ changes }, turn) =>
      each(changes, ({ status, ...fields }) => {
        const before = getTask(fields.id)
        const patch: TaskPatch = { ...readFields(fields), status: status ?? undefined }
        const after = updateTask(fields.id, patch, turn.now)
        turn.actions.push({ kind: 'task', label: changeLabel(before, after, toDay(turn.now)), id: after.id })
        return `Now ${line(after, turn.now)}`
      }),
  }),
  tool({
    name: 'look_at_projects',
    step: ({ name }) => (name ? `Checking on ${name}` : 'Checking your projects'),
    description: 'Goal, progress and latest commit of one project, or of all of them, paused and finished included.',
    input: z.object({ name: z.string().nullish() }),
    run: ({ name }, turn) => {
      const only = name ? projectNamed(name).id : null
      const projects = listOverviews(turn.now).filter(({ id }) => only === null || id === only)
      if (projects.some(({ git }) => git?.lastCommitMessage)) turn.readOutsideText = true
      return (
        projects
          .map((project) => {
            const next = project.nextTask ? ` Next task: ${project.nextTask.title}.` : ''
            const commit = project.git?.lastCommitMessage
              ? ` Last commit ${toDay(project.git.lastCommitAt!)}: "${project.git.lastCommitMessage}", ${project.git.commits7d} in the last 7 days.`
              : ''
            return `${describeProject(project, toDay(turn.now))}. Goal: ${project.goal || 'not set'}.${next}${commit}`
          })
          .join('\n') || 'No projects yet.'
      )
    },
  }),
  tool({
    name: 'create_project',
    step: ({ name }) => `Setting up ${name}`,
    description: 'Add a project the user is working on.',
    input: z.object({ name: z.string().trim().min(1), goal: z.string().nullish(), deadline: day.nullish() }),
    run: ({ name, goal, deadline }, turn) => {
      const project = createProject({ name, goal: goal ?? undefined, deadline }, turn.now)
      turn.actions.push({ kind: 'project', label: `Added project ${project.name}`, id: project.id })
      return `Added project ${project.name}.`
    },
  }),
  tool({
    name: 'update_project',
    step: ({ name }) => `Updating ${name}`,
    description: 'Rename, pause, finish, reactivate a project, or change its goal or deadline.',
    input: z.object({
      name: z.string(),
      new_name: z.string().nullish(),
      goal: z.string().nullish(),
      status: z.enum(['active', 'paused', 'done']).nullish(),
      deadline: orNone(isDay, 'YYYY-MM-DD').nullish(),
    }),
    run: ({ name, new_name, goal, status, deadline }, turn) => {
      const project = updateProject(
        projectNamed(name).id,
        {
          name: new_name ?? undefined,
          goal: goal ?? undefined,
          status: status ?? undefined,
          deadline: deadline === 'none' ? null : (deadline ?? undefined),
        },
        turn.now,
      )
      const verb = status ? { active: 'Reactivated', paused: 'Paused', done: 'Finished' }[status] : 'Updated'
      turn.actions.push({ kind: 'project', label: `${verb} project ${project.name}`, id: project.id })
      return `${verb} ${project.name}.`
    },
  }),
  tool({
    name: 'search_notes',
    step: () => 'Looking through your notes',
    description: 'Find notes that contain all the given words, or list the latest.',
    input: z.object({ search: z.string().nullish() }),
    run: ({ search }, turn) => {
      const notes = listNotes(search ?? '').slice(0, 10)
      if (notes.length === 0) return 'No notes found.'
      turn.readOutsideText = true
      return notes.map(({ id, title, preview }) => `[${id}] ${title || 'Untitled'}: ${preview}`).join('\n')
    },
  }),
  tool({
    name: 'read_note',
    step: () => 'Reading the note',
    description: 'Read a whole note. Use the id from search_notes.',
    input: z.object({ id: z.number() }),
    run: ({ id }, turn) => {
      const { title, markdown } = getNote(id)
      turn.readOutsideText = true
      const cut = markdown.length > 6000 ? `\n(${markdown.length - 6000} more characters not shown)` : ''
      return `${title || 'Untitled'}\n${markdown.slice(0, 6000)}${cut}`
    },
  }),
  tool({
    name: 'write_note',
    step: () => 'Writing it down',
    description: 'Create a note, or with an id add to the end of that note.',
    input: z.object({
      id: z.number().nullish(),
      title: z.string().nullish(),
      text: z.string().describe('Markdown'),
      project: z.string().nullish(),
    }),
    run: ({ id, title, text, project }, turn) => {
      const note = id
        ? appendToNote(id, text)
        : createNote({ title: title ?? '', markdown: text, projectId: project ? projectNamed(project).id : null }, turn.now)
      const label = `${id ? 'Added to note' : 'Created note'} "${note.title || 'Untitled'}"`
      turn.actions.push({ kind: 'note', label, id: note.id })
      return `${label}.`
    },
  }),
  tool({
    name: 'remember',
    step: () => 'Making a mental note',
    description: 'Keep a lasting fact or preference about the user. Not for things to do.',
    input: z.object({ text: z.string().trim().min(1).describe('one short sentence') }),
    run: ({ text }, turn) => {
      const memory = addMemory(text, turn.now)
      turn.actions.push({ kind: 'memory', label: `Will remember: ${memory.text}`, id: memory.id })
      return 'Remembered.'
    },
  }),
  tool({
    name: 'forget',
    step: () => 'Forgetting that',
    description: 'Forget a remembered fact, by its id.',
    input: z.object({ id: z.number() }),
    run: ({ id }, turn) => {
      const memory = listMemories().find((entry) => entry.id === id)
      if (!memory) throw new Error('Nothing is remembered under that id.')
      removeMemory(id)
      turn.actions.push({ kind: 'memory', label: `Forgot: ${memory.text}`, id: null })
      return 'Forgotten.'
    },
  }),
  tool({
    name: 'plan_day',
    step: () => 'Planning your day',
    description: 'Make a new plan for the rest of today. The note says what the user wants from it.',
    input: z.object({ note: z.string().nullish().describe('e.g. "only two hours, thesis first"') }),
    run: async ({ note }, turn) => {
      const plan = await makePlan(note ?? undefined, turn.now)
      turn.actions.push({ kind: 'plan', label: 'Planned the rest of today', id: null })
      const title = (id: number) => getTask(id).title
      const blocks = plan.blocks.map((block) => `${block.start}-${block.end} ${title(block.taskId)} (${block.reason})`)
      const later = plan.notToday.map((skip) => `Not today: ${title(skip.taskId)} (${skip.reason})`)
      return [plan.headline, ...blocks, ...later].join('\n')
    },
  }),
  tool({
    name: 'time_spent',
    step: () => 'Adding up your time',
    description: 'Time worked per project and app, today unless other days are given.',
    input: z.object({ from: day.nullish(), to: day.nullish() }),
    run: ({ from, to }, turn) => {
      const today = toDay(turn.now)
      const projects = new Map<number | null, number>()
      const apps = new Map<string, number>()
      let total = 0
      const last = to ?? today
      for (let at = from ?? last, n = 0; at <= last && n < 31; at = addDays(at, 1), n++) {
        const spent = activityDay(at)
        total += spent.totalMin
        for (const { projectId, minutes } of spent.byProject) projects.set(projectId, (projects.get(projectId) ?? 0) + minutes)
        for (const { app, minutes } of spent.byApp) apps.set(app, (apps.get(app) ?? 0) + minutes)
      }
      if (total === 0) return getSettings().watchActivity ? 'Nothing recorded.' : 'Activity tracking is turned off in Settings.'
      const names = new Map<number | null, string>(listProjects().map(({ id, name }) => [id, name]))
      const list = <K>(minutes: Map<K, number>, name: (key: K) => string) =>
        [...minutes].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([key, spent]) => `${name(key)} ${duration(spent)}`).join(', ')
      return `Total ${duration(total)}. Projects: ${list(projects, (id) => names.get(id) ?? 'no project')}. Apps: ${list(apps, String)}.`
    },
  }),
]

// ── Tools over the computer ──────────────────────────────────────────────

const computerTools = [
  tool({
    name: 'open_app',
    step: ({ name }) => `Opening ${name}`,
    description: "Open an app installed on the user's computer.",
    input: z.object({ name: z.string().trim().min(1) }),
    run: async ({ name }, turn) => {
      const opened = await getComputer()!.openApp(name)
      turn.actions.push({ kind: 'computer', label: `Opened ${opened}`, id: null })
      return `Opened ${opened}.`
    },
  }),
  tool({
    name: 'open_website',
    step: ({ url, search }) => (url ? 'Opening the site' : `Searching for ${search}`),
    description: 'Open an address in the browser, or show a web search there. You cannot read the page.',
    input: z.object({ url: z.string().nullish(), search: z.string().nullish() }),
    run: async ({ url, search }, turn) => {
      if (!url && !search) throw new Error('Give a url or a search.')
      const text = url || `https://www.google.com/search?q=${encodeURIComponent(search!)}`
      const address = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(text) && !/^[\w.-]+:\d/.test(text) ? text : `https://${text}`)
      if (!address || !/^https?:$/.test(address.protocol)) throw new Error('That is not a web address.')
      // Asked only after outside text was read, so that such text cannot send the browser anywhere.
      if (turn.readOutsideText && !namedByUser(address, turn.said)) {
        throw new Error(`The user did not name ${address.hostname}. Ask them whether to open it.`)
      }
      await getComputer()!.openWebsite(address.href)
      const label = url ? `Opened ${address.hostname.replace(/^www\./, '')}` : `Searched the web for "${search}"`
      turn.actions.push({ kind: 'computer', label, id: null })
      return `${label}.`
    },
  }),
  tool({
    name: 'open_project',
    step: ({ project }) => `Opening ${project}`,
    description: "Open a project's code.",
    input: z.object({ project: z.string(), where: z.enum(['editor', 'folder', 'terminal']) }),
    run: async ({ project: name, where }, turn) => {
      const project = projectNamed(name)
      if (!project.repoPath) throw new Error(`${project.name} has no folder yet. The user can choose one on the Projects page.`)
      await getComputer()!.openProject(project.repoPath, where)
      const place = { editor: 'in the editor', folder: 'in the file explorer', terminal: 'in a terminal' }[where]
      turn.actions.push({ kind: 'computer', label: `Opened ${project.name} ${place}`, id: null })
      return `Opened ${project.name} ${place}.`
    },
  }),
  tool({
    name: 'media',
    step: () => 'Pressing the button',
    description: 'Press a media key: music, video and the volume of the whole computer. Not for one tab or app.',
    input: z.object({
      key: z.enum(['playPause', 'next', 'previous', 'volumeUp', 'volumeDown', 'mute']),
      times: z.number().int().min(1).max(10).nullish().describe('volume only: steps of 10 percent'),
    }),
    run: ({ key, times }, turn) => {
      const presses = key.startsWith('volume') ? (times ?? 1) : 1
      for (let i = 0; i < presses; i++) getComputer()!.media(key)
      const label = {
        playPause: 'Pressed play/pause',
        next: 'Skipped to the next track',
        previous: 'Went back a track',
        volumeUp: 'Turned the volume up',
        volumeDown: 'Turned the volume down',
        mute: 'Pressed mute',
      }[key]
      turn.actions.push({ kind: 'computer', label, id: null })
      return `${label}.`
    },
  }),
  tool({
    name: 'use_app',
    step: null,
    description:
      'Look at the window in front and click and type in it, in any app or web page: write a reply, fill in a form, change something, read what is there. Asks the user before sending or changing anything.',
    input: z.object({
      goal: z.string().trim().min(1).describe('all of it, with every name, text and detail the user gave'),
      app: z.string().nullish().describe('only when it is not the window in front'),
    }),
    run: async ({ goal, app }, turn) => {
      if (!getSettings().useScreen) {
        // What leaves the computer must not get lost in the AI's own words.
        turn.notice = ASK_FOR_SCREEN
        return `Not done. The user is told: ${ASK_FOR_SCREEN}`
      }
      // What a window says may come back in the answer.
      turn.readOutsideText = true
      const { onStep, confirm, signal, said } = turn
      const outcome = await useHands({ goal, app: app ?? undefined, said, onStep, confirm, signal })
      turn.actions.push({ kind: 'computer', label: outcome, id: null })
      return outcome
    },
  }),
  tool({
    name: 'show_town',
    step: () => 'Opening the town',
    description: 'Show the town, where every project is a building: all of it, or one project. For "show me everything" or "show me <project>".',
    input: z.object({ project: z.string().nullish() }),
    run: ({ project: name }, turn) => {
      const project = name ? projectNamed(name) : null
      getComputer()!.showTown(project?.id ?? null)
      const label = `Opened the town${project ? ` at ${project.name}` : ''}`
      turn.actions.push({ kind: 'computer', label, id: null })
      return `${label}.`
    },
  }),
]

const availableTools = () => (getComputer() ? [...dataTools, ...computerTools] : dataTools)

export const toolSpecs = (): ToolSpec[] =>
  availableTools().map(({ name, description, input }) => ({ name, description, input: jsonSchema(input) }))

/** Checks the input and runs the tool. Whatever goes wrong is told to the model, which can correct itself. */
export async function runTool(call: ToolCall, turn: Turn): Promise<ToolResult> {
  const failed = (message: string) => ({ id: call.id, output: `Error: ${message}`, failed: true })
  const wanted = availableTools().find(({ name }) => name === call.name)
  if (!wanted) return failed(`There is no tool called ${call.name}.`)
  const input = wanted.input.safeParse(call.input)
  if (!input.success) return failed(z.prettifyError(input.error))
  try {
    if (wanted.step) turn.onStep(wanted.step(input.data), null)
    return { id: call.id, output: await wanted.run(input.data, turn), failed: false }
  } catch (error) {
    turn.signal.throwIfAborted()
    console.warn(`[ai] ${call.name} failed:`, error)
    return failed(error instanceof Error ? error.message : String(error))
  }
}
