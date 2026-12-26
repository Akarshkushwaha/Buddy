/** A calendar day in the user's own time zone, 'YYYY-MM-DD'. */
export type Day = string
/** Wall-clock time in 24-hour form, 'HH:MM'. */
export type Clock = string
/** Milliseconds since the Unix epoch. */
export type Ms = number

// ── Tasks ────────────────────────────────────────────────────────────────

export type TaskStatus = 'todo' | 'doing' | 'done' | 'dropped'
export type Priority = 'high' | 'normal' | 'low'
export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'monthly'
/**
 * A task is work to finish. An event is a fixed commitment (a class, a call): it blocks
 * time in the plan and closes itself once its end time has passed, so it is never "late".
 */
export type TaskKind = 'task' | 'event'

export interface Task {
  id: number
  kind: TaskKind
  title: string
  notes: string
  status: TaskStatus
  priority: Priority
  dueDate: Day | null
  /** Only set together with dueDate. For an event this is its start time. */
  dueTime: Clock | null
  /** How long the work takes. For an event this is its length. */
  estimateMin: number | null
  projectId: number | null
  remindAt: Ms | null
  repeat: Repeat | null
  startedAt: Ms | null
  completedAt: Ms | null
  createdAt: Ms
  updatedAt: Ms
}

export interface TaskInput {
  title: string
  kind?: TaskKind
  notes?: string
  priority?: Priority
  dueDate?: Day | null
  dueTime?: Clock | null
  estimateMin?: number | null
  projectId?: number | null
  /** Left out: a timed task gets a reminder 10 minutes ahead. null: no reminder. */
  remindAt?: Ms | null
  repeat?: Repeat | null
}

export type TaskPatch = Partial<TaskInput> & { status?: TaskStatus }

export interface TaskFilter {
  /** 'open' means todo or doing. Defaults to 'open'. */
  status?: 'open' | 'done' | 'dropped' | 'all'
  projectId?: number
  /** Only tasks due on or before this day. */
  dueBy?: Day
  search?: string
  limit?: number
}

// ── Projects ─────────────────────────────────────────────────────────────

export type ProjectStatus = 'active' | 'paused' | 'done'

export interface Project {
  id: number
  name: string
  goal: string
  status: ProjectStatus
  deadline: Day | null
  repoPath: string | null
  /** Slot 0–7 in the project colour palette (--project-0 … --project-7). */
  color: number
  createdAt: Ms
  updatedAt: Ms
}

export interface ProjectInput {
  name: string
  goal?: string
  status?: ProjectStatus
  deadline?: Day | null
  repoPath?: string | null
}

export interface GitState {
  branch: string | null
  lastCommitAt: Ms | null
  lastCommitMessage: string | null
  commits7d: number
  uncommitted: number
  scannedAt: Ms
  /** Why the folder could not be read, or null when the scan worked. */
  error: string | null
}

export interface ProjectOverview extends Project {
  /** Dropped tasks and events are not counted. */
  tasksTotal: number
  tasksDone: number
  tasksOpen: number
  tasksLate: number
  /** Sum of the estimates on open tasks. */
  minutesLeft: number
  nextTask: Pick<Task, 'id' | 'title' | 'dueDate'> | null
  git: GitState | null
  /** Whole days since the last commit, finished task or tracked time. */
  quietDays: number
}

export interface FoundRepo {
  name: string
  path: string
  lastCommitAt: Ms | null
}

/** A task the AI suggests. Nothing is saved until the user accepts it. */
export interface TaskDraft {
  title: string
  priority: Priority
  estimateMin: number | null
}

// ── Notes and memory ─────────────────────────────────────────────────────

export interface NoteSummary {
  id: number
  title: string
  preview: string
  projectId: number | null
  pinned: boolean
  createdAt: Ms
  updatedAt: Ms
}

export interface Note extends NoteSummary {
  /** BlockNote document as JSON. Empty when the note was written as Markdown and never opened in the editor. */
  blocks: string
  markdown: string
}

export interface NoteInput {
  title?: string
  blocks?: string
  markdown?: string
  projectId?: number | null
  pinned?: boolean
}

/** Something the assistant should always know about the user. */
export interface Memory {
  id: number
  text: string
  createdAt: Ms
}

// ── Plan and today ───────────────────────────────────────────────────────

export interface PlanBlock {
  taskId: number
  start: Clock
  end: Clock
  /** Why it sits here, in a few words. */
  reason: string
  /** Pinned to its time because the task or event has one. */
  fixed: boolean
}

export interface DayPlan {
  day: Day
  headline: string
  blocks: PlanBlock[]
  /** Open work the plan leaves for another day, and why. */
  notToday: { taskId: number; reason: string }[]
  source: 'ai' | 'rules'
  createdAt: Ms
}

export interface UpcomingItem {
  taskId: number
  kind: TaskKind
  title: string
  dueTime: Clock | null
  estimateMin: number | null
  projectId: number | null
  repeat: Repeat | null
}

export interface TodayView {
  day: Day
  now: Ms
  plan: DayPlan | null
  /** Every task this view mentions, by id. */
  tasks: Record<number, Task>
  /** The one thing to do now. */
  current: { taskId: number; reason: string; start: Clock | null; end: Clock | null } | null
  /** Minutes the day is running behind the plan; 0 when on time. */
  behindMin: number
  /** Open and due today or late, but missing from the plan. */
  unplanned: number[]
  late: number[]
  doneToday: number[]
  /** The next seven days, repeats included. Days with nothing are left out. */
  upcoming: { day: Day; items: UpcomingItem[] }[]
  /** Active projects nobody has touched for a week or more. */
  quiet: { projectId: number; quietDays: number; tasksOpen: number; uncommitted: number }[]
  /** Past the end-of-day time: show the review instead of the next task. */
  dayOver: boolean
}

// ── Assistant ────────────────────────────────────────────────────────────

export interface ChatAction {
  /** 'computer' is something done outside Buddy, such as opening an app. */
  kind: 'task' | 'project' | 'note' | 'memory' | 'plan' | 'computer'
  /** What was done, e.g. 'Added "Send invoice" for tomorrow'. */
  label: string
  id: number | null
}

export interface ChatMessage {
  id: number
  role: 'user' | 'assistant'
  text: string
  actions: ChatAction[]
  createdAt: Ms
}

export interface CaptureIds {
  tasks: number[]
  projects: number[]
  notes: number[]
  memories: number[]
}

export interface CaptureResult {
  /** Everything that was saved, for the list of results. */
  tasks: Task[]
  projects: Project[]
  notes: NoteSummary[]
  memories: Memory[]
  /** False when no AI was reachable and the built-in date parser was used. */
  usedAi: boolean
}

export type ProviderId = 'sarvam' | 'groq' | 'gemini' | 'anthropic'

export interface AiStatus {
  providers: Record<ProviderId, { hasKey: boolean; model: string }>
  /** Who answers first right now, or null with no key at all. */
  active: ProviderId | null
  /** Whether he can turn speech into text, which needs a Sarvam or Groq key. */
  speech: boolean
}

export interface UpdateStatus {
  /** The version that is running. */
  version: string
  state: 'off' | 'unknown' | 'looking' | 'latest' | 'found' | 'loading' | 'installing'
  /** A newer version, once there is one. */
  next: string | null
  /** How much of it has been downloaded, 0 to 100. */
  percent: number
  problem: string | null
}

// ── Buddy himself ────────────────────────────────────────────────────────

/** What Buddy is doing. It decides his pose, his face and his sounds. */
export type BuddyActivity =
  /** Nothing to do: looks around, sits, scratches. */
  | 'idle'
  /** The user has been away for a while. */
  | 'sleeping'
  /** Hearing the user speak. */
  | 'listening'
  /** Has the words, waits for the AI. */
  | 'thinking'
  /** Doing something: a tool runs, or he uses an app. `step` says what. */
  | 'working'
  | 'talking'
  /** Needs a yes or no before he goes on. */
  | 'asking'
  /** Something went wrong or he did not understand. */
  | 'sorry'

export interface BuddyState {
  activity: BuddyActivity
  /** What the user said, as it was heard. */
  heard: string | null
  /** What Buddy says or asks, in plain words. */
  says: string | null
  /** The one thing he is doing right now, e.g. 'Typing the title'. */
  step: string | null
  /** What he got done for this request. */
  actions: ChatAction[]
  /** Where on the screen he works, in CSS pixels, so that he can go there and look at it. */
  at: { x: number; y: number } | null
  /** Counts up for every new request. */
  turn: number
}

/** climb: across the screen, holding on. sit: on a window's upper edge. hang: from its lower edge. peek: from behind it. */
export type BuddyGait = 'stand' | 'walk' | 'run' | 'climb' | 'sit' | 'hang' | 'peek' | 'fall'

/** How he stands and moves on the desktop. The main process moves his window; this says what his body does meanwhile. */
export interface BuddyPose {
  /** False behind a full-screen app, on the lock screen and while he is in the town. */
  visible: boolean
  gait: BuddyGait
  /** Holds on without moving. Only of interest while he climbs. */
  still: boolean
  /** -1 left, 0 to the viewer, 1 right. */
  facing: -1 | 0 | 1
  /** The user holds him by the hood. */
  carried: boolean
  /** Which side of him the bubble is on, and whether it grows up or down from his mouth. */
  side: 'left' | 'right'
  grow: 'up' | 'down'
}

/** A piece of speech for the window to play. The mouth moves with its sound. */
export interface VoiceClip {
  turn: number
  /** WAV, or null: then the Windows voice reads `text`. */
  wav: Uint8Array | null
  text: string
  last: boolean
}

// ── Voice and activity ───────────────────────────────────────────────────

export interface Dictation {
  id: number
  raw: string
  text: string
  /** The app it was typed into, when known. */
  app: string | null
  seconds: number
  createdAt: Ms
}

export interface ActivitySpan {
  app: string
  projectId: number | null
  startedAt: Ms
  endedAt: Ms
}

export interface ActivityDay {
  day: Day
  /** Neighbouring spans in the same app and project are merged. */
  spans: ActivitySpan[]
  totalMin: number
  /** Largest first. projectId null is time outside any project. */
  byProject: { projectId: number | null; minutes: number }[]
  byApp: { app: string; minutes: number }[]
}

// ── Settings ─────────────────────────────────────────────────────────────

export interface Settings {
  name: string
  onboarded: boolean
  /** When the morning plan is made. */
  dayStart: Clock
  /** When planning stops and the evening review starts. */
  dayEnd: Clock
  /** Minutes between "what's next" nudges; 0 turns them off. */
  checkInMin: number
  /** Folder that holds the user's repositories. */
  projectsRoot: string | null
  watchActivity: boolean
  /** App names that are never recorded. */
  ignoredApps: string[]
  provider: ProviderId | 'auto'
  models: Record<ProviderId, string>
  dictateHotkey: string
  talkHotkey: string
  captureHotkey: string
  openHotkey: string
  /** Remove filler words and fix self-corrections after transcribing. */
  cleanDictation: boolean
  /** Names and terms speech-to-text should spell correctly. */
  dictionary: string[]
  /** ISO code such as 'en' or 'hi'; null lets the model detect it. */
  speechLanguage: string | null
  /** Read typed-chat replies aloud too. Talk mode always answers aloud. */
  speakReplies: boolean
  /** 'sarvam' speaks Indian languages and needs its key. 'buddy' is made on this computer. 'windows' is the one Windows has. */
  voice: 'sarvam' | 'buddy' | 'windows'
  /** Which of Sarvam's voices he has. */
  sarvamVoice: 'nupur' | 'chhavi'
  /** Listen for "Hey Buddy". The sound stays on this computer until he hears his name. */
  wakeWord: boolean
  /** May look at the window in front and use the mouse and keyboard in it. Sends what the window shows to the AI. */
  useScreen: boolean
  openAtLogin: boolean
  theme: 'system' | 'light' | 'dark'
}

export type HotkeyId = 'dictate' | 'talk' | 'capture' | 'open'

export interface HotkeyStatus {
  id: HotkeyId
  accelerator: string
  /** False when another app already owns the shortcut. */
  registered: boolean
}
