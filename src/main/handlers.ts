import type { Api } from '@shared/api'
import { aiStatus, capture, draftTasks, saveKey, sendChat, testProvider, transcribe, undoCapture } from './ai'
import {
  activityDay,
  clearActivity,
  clearMessages,
  listDictations,
  listMessages,
  removeDictation,
} from './db/history'
import {
  addMemory,
  createNote,
  getNote,
  listMemories,
  listNotes,
  removeMemory,
  removeNote,
  saveNote,
} from './db/notes'
import { createProject, listOverviews, listProjects, removeProject, updateProject } from './db/projects'
import { getSettings, saveSettings } from './db/settings'
import { createTask, listTasks, moveUnfinished, removeTask, updateTask } from './db/tasks'
import { discoverRepos, scanAll } from './git'
import { parseLine } from './parse'
import { doLater, makePlan } from './planner'
import { todayView } from './today'

/** Calls that need Electron itself. They are answered in src/main/index.ts. */
export type DesktopCall =
  | 'dictation.toggle'
  | 'buddy.state'
  | 'buddy.listen'
  | 'buddy.tell'
  | 'buddy.answer'
  | 'buddy.stop'
  | 'buddy.touchable'
  | 'buddy.carry'
  | 'buddy.drop'
  | 'buddy.type'
  | 'buddy.say'
  | 'buddy.menu'
  | 'buddy.pose'
  | 'buddy.bubble'
  | 'speech.speak'
  | 'voice.hear'
  | 'voice.micFailed'
  | 'voice.played'
  | 'town.open'
  | 'projects.openFolder'
  | 'update.status'
  | 'update.look'
  | 'update.install'
  | 'app.hotkeys'
  | 'app.recordingKeys'
  | 'app.pickFolder'
  | 'app.openExternal'
  | 'app.windowButtons'

export type Handlers<K extends keyof Api = keyof Api> = {
  [N in K]: (...args: Parameters<Api[N]>) => ReturnType<Api[N]> | Promise<ReturnType<Api[N]>>
}

/** Everything that works on data alone, so the interface can also run in a plain browser during development. */
export const dataHandlers: Handlers<Exclude<keyof Api, DesktopCall>> = {
  'today.get': () => todayView(),
  'plan.make': (note) => makePlan(note),
  'plan.later': (taskId) => doLater(taskId),

  'tasks.list': (filter) => listTasks(filter),
  'tasks.create': (input) => createTask(input),
  'tasks.quickAdd': (line, defaults) => createTask({ ...defaults, ...parseLine(line, listProjects()) }),
  'tasks.update': (id, patch) => updateTask(id, patch),
  'tasks.remove': removeTask,
  'tasks.moveUnfinished': (to) => moveUnfinished(to),

  'projects.list': () => listOverviews(),
  'projects.create': (input) => {
    const project = createProject(input)
    if (project.repoPath) void scanAll()
    return project
  },
  'projects.update': (id, patch) => {
    const project = updateProject(id, patch)
    if (patch.repoPath) void scanAll()
    return project
  },
  'projects.remove': removeProject,
  'projects.discover': discoverRepos,
  'projects.scan': scanAll,
  'projects.draftTasks': draftTasks,

  'notes.list': listNotes,
  'notes.get': getNote,
  'notes.create': (input) => createNote(input),
  'notes.save': (id, patch) => saveNote(id, patch),
  'notes.remove': removeNote,

  'memory.list': listMemories,
  'memory.add': (text) => addMemory(text),
  'memory.remove': removeMemory,

  'chat.list': () => listMessages(),
  'chat.send': sendChat,
  'chat.clear': clearMessages,

  'capture.run': capture,
  'capture.undo': undoCapture,
  'speech.transcribe': transcribe,
  // The desktop app makes his own voice. Without it the Windows voice reads.

  'dictation.list': () => listDictations(),
  'dictation.remove': removeDictation,

  'activity.day': activityDay,
  'activity.clear': () => clearActivity(),

  'settings.get': getSettings,
  'settings.set': saveSettings,

  'ai.status': aiStatus,
  'ai.setKey': (provider, key) => {
    saveKey(provider, key)
    return aiStatus()
  },
  'ai.test': testProvider,
}

/** Runs one call and reports failure as a value, so a window gets the message without Electron's wrapping. */
export async function answer(
  handlers: Partial<Handlers>,
  name: string,
  args: unknown[],
): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  try {
    if (!Object.hasOwn(handlers, name)) throw new Error(`Unknown call: ${name}`)
    const handler = handlers[name as keyof Api] as (...args: unknown[]) => unknown
    return { ok: true, value: await handler(...args) }
  } catch (error) {
    console.error(`${name} failed:`, error)
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
