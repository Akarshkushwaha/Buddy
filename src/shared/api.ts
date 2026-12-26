import type {
  ActivityDay,
  BuddyPose,
  BuddyState,
  AiStatus,
  CaptureIds,
  CaptureResult,
  ChatMessage,
  Day,
  DayPlan,
  Dictation,
  FoundRepo,
  HotkeyStatus,
  Memory,
  Note,
  NoteInput,
  NoteSummary,
  Project,
  ProjectInput,
  ProjectOverview,
  ProviderId,
  Settings,
  Task,
  TaskDraft,
  TaskFilter,
  TaskInput,
  TaskPatch,
  TodayView,
  VoiceClip,
  UpdateStatus,
} from './types'

/** Every call a window can make to the main process. Handlers live in src/main/handlers.ts and index.ts. */
export interface Api {
  'today.get': () => TodayView
  /** Plans the rest of today. The note steers it: "I only have two hours". */
  'plan.make': (note?: string) => DayPlan
  /** Moves a task to the end of today's plan. */
  'plan.later': (taskId: number) => void

  'tasks.list': (filter?: TaskFilter) => Task[]
  'tasks.create': (input: TaskInput) => Task
  /** Reads dates, times and !high from one typed line, without AI. */
  'tasks.quickAdd': (line: string, defaults?: Partial<TaskInput>) => Task
  'tasks.update': (id: number, patch: TaskPatch) => Task
  'tasks.remove': (id: number) => void
  /** Moves every open task due today or earlier to another day. Returns how many moved. */
  'tasks.moveUnfinished': (to: Day) => number

  'projects.list': () => ProjectOverview[]
  'projects.create': (input: ProjectInput) => Project
  'projects.update': (id: number, patch: Partial<ProjectInput>) => Project
  /** Tasks and notes in the project are kept, without a project. */
  'projects.remove': (id: number) => void
  /** Git folders under the projects folder that are not in Buddy yet. */
  'projects.discover': () => FoundRepo[]
  'projects.scan': () => void
  /** Suggests tasks from the README and recent commits. Saves nothing. */
  'projects.draftTasks': (id: number) => TaskDraft[]
  'projects.openFolder': (id: number) => void

  'notes.list': (search?: string) => NoteSummary[]
  'notes.get': (id: number) => Note
  'notes.create': (input?: NoteInput) => Note
  'notes.save': (id: number, patch: NoteInput) => Note
  'notes.remove': (id: number) => void

  'memory.list': () => Memory[]
  'memory.add': (text: string) => Memory
  'memory.remove': (id: number) => void

  'chat.list': () => ChatMessage[]
  /** Resolves with the assistant's reply, after any actions it took. */
  'chat.send': (text: string) => ChatMessage
  'chat.clear': () => void

  /** Turns free text into tasks, projects, notes and memories, and saves them. */
  'capture.run': (text: string) => CaptureResult
  'capture.undo': (ids: CaptureIds) => void

  'speech.transcribe': (audio: Uint8Array, mime: string) => string

  /** One natural-voice clip (WAV) per call, or null when the Windows voice should read it. */
  'speech.speak': (text: string) => Uint8Array | null

  /** Starts writing down what the user says into the app in front, or stops. */
  'dictation.toggle': () => void
  'dictation.list': () => Dictation[]
  'dictation.remove': (id: number) => void

  'activity.day': (day: Day) => ActivityDay
  'activity.clear': () => void

  'settings.get': () => Settings
  'settings.set': (patch: Partial<Settings>) => Settings

  'ai.status': () => AiStatus
  /** An empty key removes it. Keys are encrypted and never sent back to a window. */
  'ai.setKey': (provider: ProviderId, key: string) => AiStatus
  /** Makes one tiny request; throws with a readable reason when it fails. */
  'ai.test': (provider: ProviderId) => void

  'buddy.state': () => BuddyState
  /** Starts listening, or stops and answers when already listening. */
  'buddy.listen': () => void
  /** The same as saying it. */
  'buddy.tell': (text: string) => void
  /** The answer to a question he asked. */
  'buddy.answer': (yes: boolean) => void
  /** Stops listening, talking and whatever he is doing, at once. */
  'buddy.stop': () => void
  /** The pointer is over him or a button, so his window takes the mouse. Otherwise clicks go through it. */
  'buddy.touchable': (on: boolean) => void
  /** The user carries him around. dx and dy are CSS pixels since the last call. */
  'buddy.carry': (dx: number, dy: number) => void
  /** The user lets go of him. He falls to the taskbar and stays there. */
  'buddy.drop': () => void
  /** Opens his text field, for when speaking is not possible, or closes it. */
  'buddy.type': (on: boolean) => void
  /** Only during the first meeting: he says this now, instead of what he was saying. */
  'buddy.say': (text: string) => void
  /** The small menu of a right click. */
  'buddy.menu': () => void
  'buddy.pose': () => BuddyPose
  /** His page has something in the speech bubble, so its window has to be there. */
  'buddy.bubble': (on: boolean) => void

  /** Microphone sound for the wake word and for speech: 16 kHz mono, 100 ms at a time. */
  'voice.hear': (samples: Float32Array) => void
  'voice.micFailed': (message: string) => void
  /** Everything of this turn has been played. */
  'voice.played': (turn: number) => void

  /** Opens the town, at a project, a note or a page when given. */
  'town.open': (to?: Events['navigate']) => void

  'update.status': () => UpdateStatus
  /** Looks for a new version now. */
  'update.look': () => void
  /** Downloads the new version and restarts as it. */
  'update.install': () => void

  'app.hotkeys': () => HotkeyStatus[]
  /** While the user presses keys for a new shortcut, the current ones must not fire. */
  'app.recordingKeys': (on: boolean) => void
  'app.pickFolder': () => string | null
  'app.openExternal': (url: string) => void
  /** The colour of the window buttons Windows draws over the town, so that they can be seen at every hour. */
  'app.windowButtons': (color: string) => void
}

export type View = 'today' | 'tasks' | 'projects' | 'notes' | 'assistant' | 'activity' | 'settings'

/** What changed, so windows know which queries to run again. */
export type Topic =
  | 'tasks'
  | 'projects'
  | 'notes'
  | 'memory'
  | 'chat'
  | 'plan'
  | 'dictation'
  | 'activity'
  | 'settings'
  | 'ai'
  | 'update'

/** Messages the main process pushes to windows. */
export interface Events {
  changed: Topic[]
  navigate: { view: View; id?: number }
  buddy: BuddyState
  pose: BuddyPose
  /** His feet have just come down. */
  landed: null
  /** Where the mouse pointer is, in CSS pixels from the upper left corner of his window and of his bubble's. Null when far away. */
  pointer: { body: { x: number; y: number }; bubble: { x: number; y: number } } | null
  /** His text field opens or closes. */
  typing: boolean
  voiceClip: VoiceClip
  /** Be quiet now and forget the clips that wait. */
  voiceHush: null
  /** Whether the window should have the microphone open and send its sound. */
  voiceMic: boolean
}

/** What the preload script puts on window.buddy. */
export interface Bridge {
  call: (
    name: keyof Api,
    args: unknown[],
  ) => Promise<{ ok: true; value: unknown } | { ok: false; error: string }>
  on: <E extends keyof Events>(event: E, listener: (payload: Events[E]) => void) => () => void
}
