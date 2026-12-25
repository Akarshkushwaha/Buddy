import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { View } from '@shared/api'
import type { Settings } from '@shared/types'
import { settingsPage } from './components/settings/pages'
import { Sheet } from './components/sheet/Sheet'
import { openTask, TaskDialog } from './components/TaskDialog'
import { useEveryMinute } from './components/today/useEveryMinute'
import { cx, Toasts } from './components/ui'
import { Headline } from './components/world/Headline'
import { Signpost, signs } from './components/world/Signpost'
import { Sky } from './components/world/Sky'
import { useEvent, useQuery } from './lib/api'
import { useHour, useLight, useWindowButtons } from './lib/light'
import { navigate, type Place, place } from './lib/nav'
import { useWidth } from './lib/useWidth'
import { ActivityView } from './views/ActivityView'
import { NotesView } from './views/NotesView'
import { ProjectsView } from './views/ProjectsView'
import { SettingsView } from './views/SettingsView'
import { TasksView } from './views/TasksView'
import { TodayView } from './views/TodayView'

// The sky is there at once, the 3D town a moment later.
const Town = lazy(() => import('./town').then((module) => ({ default: module.Town })))
const FirstMeeting = lazy(() => import('./views/FirstMeeting').then((module) => ({ default: module.FirstMeeting })))

/** Beside an open sheet, the signpost takes this much of the town at the left. */
const SIGNPOST = 200

type SheetView = Exclude<View, 'assistant'>

const views: Record<SheetView, (props: { id?: number }) => React.ReactNode> = {
  today: TodayView,
  tasks: TasksView,
  projects: ProjectsView,
  notes: NotesView,
  activity: ActivityView,
  settings: SettingsView,
}

function open(to: Place): void {
  // The conversation is a page of Settings now; the main process still calls it 'assistant'.
  if (to.view !== 'assistant') return navigate(to.view, to.id)
  settingsPage.set('log')
  navigate('settings')
}

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && target.matches('input, textarea, select, [contenteditable=true], [contenteditable=true] *')

/** 1 to 6 open the signs, Escape goes back to the town. */
function onKey(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]')) return
  if (event.key === 'Escape') {
    // Out of the field first: closing the sheet at once would surprise someone who is writing.
    // The editor's own menus close by themselves.
    if (document.querySelector('.bn-suggestion-menu')) return
    if (isTyping(event.target)) (document.activeElement as HTMLElement).blur()
    else navigate(null)
  } else if (!isTyping(event.target)) {
    const sign = signs[Number(event.key) - 1]
    if (sign) navigate(place.get().view === sign.view ? null : sign.view)
  }
}

export function App() {
  const settings = useQuery('settings.get', [], ['settings']).data
  const light = useLight(settings?.theme)
  const { view } = place.use()
  useWindowButtons(light.colors[view && settings?.onboarded ? '--ink' : '--sky-ink']!)
  useEvent('navigate', open)
  if (!settings) return <Sky />
  return (
    <div className="relative isolate h-full overflow-clip">
      {settings.onboarded ? <Home settings={settings} /> : <Suspense fallback={<Sky />}><FirstMeeting settings={settings} /></Suspense>}
      <TaskDialog />
      <Toasts />
    </div>
  )
}

function Home({ settings }: { settings: Settings }) {
  const here = place.use()
  const view = here.view === 'assistant' ? 'settings' : here.view
  const projects = useQuery('projects.list', [], ['projects', 'tasks']).data
  const today = useQuery('today.get', [], ['tasks', 'plan', 'projects', 'settings'])
  useEveryMinute(today.reload)
  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const hour = useHour()
  const room = useWidth()
  const widthOf = (name: SheetView) => (name === 'notes' ? Math.min(820, Math.round(room * 0.64)) : room >= 1500 ? 470 : 446)
  const covered = view ? widthOf(view) : 0
  const now = today.data?.current ? today.data.tasks[today.data.current.taskId]?.projectId : null
  const focus = view === 'projects' ? (here.id ?? null) : view === 'today' ? (now ?? null) : null

  return (
    <>
      <Sky />
      {projects && (
        <Suspense>
          <Town
            projects={projects}
            tasks={Object.values(today.data?.tasks ?? {})}
            today={today.data ?? null}
            hour={hour}
            focus={focus}
            inset={view ? covered - SIGNPOST : 0}
            onOpenProject={(id) => navigate('projects', id)}
            onOpenTask={(id) => {
              const task = today.data?.tasks[id]
              if (task) openTask(task)
            }}
            onBackground={() => navigate(null)}
          />
        </Suspense>
      )}
      {/* The whole upper edge moves the window, like a title bar. */}
      <div className="drag absolute inset-x-0 top-0 h-9" />
      {today.data && projects && (
        <div
          className={cx('absolute top-9 left-9 w-[min(46rem,100%-4.5rem)] transition-opacity duration-200', view && 'pointer-events-none opacity-0')}
          inert={view !== null}
        >
          <Headline view={today.data} projects={projects} />
        </div>
      )}
      <Signpost settings={settings} />
      <Sheets view={view} id={here.id} widthOf={widthOf} />
    </>
  )
}

/** The open sheet, and for a moment the one it replaces, on its way out. */
function Sheets({ view, id, widthOf }: { view: SheetView | null; id?: number; widthOf: (view: SheetView) => number }) {
  const [current, setCurrent] = useState({ view, id })
  const [leaving, setLeaving] = useState<{ view: SheetView; id?: number } | null>(null)
  if (current.view !== view || current.id !== id) {
    if (current.view && current.view !== view) setLeaving({ view: current.view, id: current.id })
    else if (leaving?.view === view) setLeaving(null)
    setCurrent({ view, id })
  }

  // The keyboard goes back to where it came from.
  const last = useRef(view)
  useEffect(() => {
    if (!view && last.current) document.querySelector<HTMLElement>(`[data-sign=${last.current}]`)?.focus({ preventScroll: true })
    last.current = view
  }, [view])

  const sheet = (at: { view: SheetView; id?: number }, isLeaving: boolean) => {
    const Content = views[at.view]
    return (
      <Sheet
        key={at.view}
        label={signs.find((sign) => sign.view === at.view)!.label}
        width={widthOf(at.view)}
        leaving={isLeaving}
        onGone={() => setLeaving(null)}
      >
        <Content id={at.id} />
      </Sheet>
    )
  }
  return (
    <>
      {leaving && leaving.view !== view && sheet(leaving, true)}
      {view && sheet({ view, id }, false)}
    </>
  )
}
