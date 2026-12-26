import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import type { BuddyActivity, FoundRepo, ProjectOverview, ProviderId, Settings } from '@shared/types'
import { addRepos } from '../components/projects/RepoChoice'
import { ago } from '../components/projects/words'
import { providers } from '../components/settings/ProviderKey'
import { saveSettings } from '../components/settings/save'
import { WebLink } from '../components/settings/WebLink'
import { Button, cx, TextButton, TextInput } from '../components/ui'
import { MicButton } from '../components/voice/MicButton'
import { BrainDump } from '../components/world/BrainDump'
import { Host, place } from '../components/world/Host'
import { Plot } from '../components/world/Plot'
import { call, useAction, useNow, useQuery } from '../lib/api'
import { navigate } from '../lib/nav'
import { toast } from '../lib/toast'

const steps = ['name', 'key', 'hey', 'apps', 'time', 'projects', 'mind'] as const
type Step = (typeof steps)[number]

const none: ProjectOverview[] = []

/** What the user does right now, so that Buddy can react to it. */
type Mood = Extract<BuddyActivity, 'idle' | 'listening' | 'thinking'>

/**
 * The first start. Buddy climbs into an empty plot and asks one thing at a time; every question can be skipped,
 * and all of them work without AI, microphone or internet.
 */
export function FirstMeeting({ settings }: { settings: Settings }) {
  const ai = useQuery('ai.status', [], ['ai']).data
  const [step, setStep] = useState<Step>('name')
  const [here, setHere] = useState(false)
  // Known here at once, while the saved settings take a moment to come back.
  const [name, setName] = useState(settings.name)
  const [mood, setMood] = useState<Mood>('idle')
  const [chosen, setChosen] = useState<FoundRepo[]>([])
  // Decided once: a key that is already there needs no question, but one that is just being added must not end it.
  const hadKey = useRef<boolean | null>(null)
  if (ai && hadKey.current === null) hadKey.current = ai.active !== null

  const go = (by: 1 | -1) => {
    setMood('idle')
    let at = steps.indexOf(step) + by
    if (steps[at] === 'key' && hadKey.current) at += by
    if (at >= steps.length) return void finish()
    setStep(steps[Math.max(0, at)]!)
  }
  const [finish] = useAction(async () => {
    await call('settings.set', { onboarded: true })
    navigate(null)
    // The town opens at once; the plan appears in it when it is ready.
    call('plan.make').catch((error: Error) => toast(error.message, { tone: 'error' }))
  })

  const projects = useQuery('projects.list', [], ['projects', 'tasks']).data ?? none
  const question = questionFor(step, { settings, name, setName, next: () => go(1), setMood, chosen, setChosen })
  const line = useRef(question.says)
  line.current = question.says
  // Once for each step. Nothing waits for his voice, and without one the words are there to read.
  useEffect(() => {
    if (here) call('buddy.say', line.current).catch(() => {})
  }, [here, step])
  return (
    <div className="absolute inset-0" style={place}>
      <Plot chosen={chosen} projects={projects} />
      <div className="drag absolute inset-x-0 top-0 h-9" />
      {ai && <Host words={question.says} mood={mood} onArrived={() => setHere(true)} />}
      {here && (
        <section
          key={step}
          aria-label={question.says}
          className="absolute bottom-(--mouth-y) left-[calc(var(--host-x)+var(--tall)*0.36)] w-108 origin-[-2rem_56%] translate-y-[44%] animate-[pop_360ms_ease-out] rounded-[30px_24px_32px_26px] bg-sheet px-8 pt-6 pb-5 shadow-float"
        >
          <svg aria-hidden width="46" height="52" viewBox="0 0 46 52" className="absolute top-[calc(56%-33px)] -left-[42px] fill-sheet">
            <path d="M46 2C34 14 20 25 2 33c16 3 31 8 44 17Z" />
          </svg>
          <h1 aria-live="polite" className="voice text-2xl text-balance">
            {question.says}
          </h1>
          <div className="mt-3">{question.answer}</div>
          <div className="mt-5 -ml-2 flex justify-between">
            <Button look="ghost" onClick={() => go(1)}>
              {step === 'mind' ? 'Later, show me the town' : 'Skip this'}
            </Button>
            {step !== 'name' && (
              <Button look="ghost" onClick={() => go(-1)}>
                Back
              </Button>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

interface Asking {
  settings: Settings
  name: string
  setName: (name: string) => void
  next: () => void
  setMood: (mood: Mood) => void
  chosen: FoundRepo[]
  setChosen: (repos: FoundRepo[]) => void
}

function questionFor(step: Step, asking: Asking): { says: string; answer: ReactNode } {
  const { name, next } = asking
  switch (step) {
    case 'name':
      return { says: 'Hi! I am Buddy. And who are you?', answer: <NameAnswer {...asking} /> }
    case 'key':
      return {
        says: `${name ? `Good to meet you, ${name}. ` : ''}To think along with you, I need a key to an AI.`,
        answer: <KeyAnswer next={next} />,
      }
    case 'hey':
      return {
        says: 'Shall I come when you say “Hey Buddy”?',
        answer: (
          <YesNo {...asking} yes="Yes, listen for it" no="No, I will press a key" save={(wakeWord) => ({ wakeWord })}>
            The microphone then stays open, but this computer alone listens for my name: no sound leaves it until I hear it.
          </YesNo>
        ),
      }
    case 'apps':
      return {
        says: 'May I use your apps for you?',
        answer: (
          <YesNo {...asking} yes="Yes, when I ask" no="No, hands off" save={(useScreen) => ({ useScreen })}>
            Only when you ask me to do something, I look at the window in front and click and type in it; what it shows is sent to the
            AI provider. With a free Gemini key, Google may use it to improve its products.
          </YesNo>
        ),
      }
    case 'time':
      return {
        says: 'Shall I write down where your time goes?',
        answer: (
          <YesNo {...asking} yes="Yes, write it down" no="No, thanks" save={(watchActivity) => ({ watchActivity })}>
            I note which app is in front, its window title and for how long; that stays on this computer and is deleted after 30 days.
          </YesNo>
        ),
      }
    case 'projects':
      return { says: 'Where do you keep your projects?', answer: <ProjectsAnswer {...asking} /> }
    case 'mind':
      return {
        says: 'Now tell me everything on your mind.',
        answer: (
          <>
            <p className="mb-3 text-ink-2">Deadlines, half-finished work, bills, promises, ideas. In any order, I sort it.</p>
            <BrainDump onBusy={(busy) => asking.setMood(busy ? 'thinking' : 'idle')} onSorted={next} />
          </>
        ),
      }
  }
}

/** Speaking an answer, where that is possible. */
function Speak({ onText, setMood }: { onText: (text: string) => void; setMood: Asking['setMood'] }) {
  const canHear = useQuery('ai.status', [], ['ai']).data?.speech
  if (!canHear) return null
  return (
    <MicButton
      onText={onText}
      onError={(message) => toast(message, { tone: 'error' })}
      onListening={(on) => setMood(on ? 'listening' : 'idle')}
    />
  )
}

/** 'My name is Sam.' is Sam. */
export const nameIn = (spoken: string) =>
  spoken
    .trim()
    .replace(/^(?:(?:hi|hey|hello)[,!.]?\s+)?(?:buddy[,!.]?\s+)?(?:i am|i['’]m|my name is|my name['’]s|call me|it['’]s|this is)\s+/i, '')
    .replace(/[.!,]+$/, '')

function NameAnswer({ name: known, setName: remember, next, setMood }: Asking) {
  const [name, setName] = useState(known)
  const [save, saving] = useAction(async (text: string) => {
    const name = nameIn(text)
    if (!(await saveSettings({ name }))) return
    remember(name)
    next()
  })
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        void save(name)
      }}
    >
      <TextInput
        aria-label="Your name"
        autoFocus
        autoComplete="off"
        placeholder="Your name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        className="h-11! w-auto! min-w-40 flex-1 text-lg!"
      />
      <Speak setMood={setMood} onText={(spoken) => setName(nameIn(spoken))} />
      <Button look="solid" type="submit" className="h-11!" busy={saving} disabled={!name.trim()}>
        That is me
      </Button>
    </form>
  )
}

const KEYS: Partial<Record<ProviderId, RegExp>> = { groq: /^gsk_/, gemini: /^(AIza|AQ\.)/, anthropic: /^sk-ant-/ }
/** Whose key it is can be seen from how it starts. */
const providerOf = (key: string) => providers.find(({ id }) => KEYS[id]?.test(key.trim())) ?? providers[0]!

function KeyAnswer({ next }: { next: () => void }) {
  const [key, setKey] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [save, saving] = useAction(async () => {
    const provider = providerOf(key)
    setProblem(null)
    try {
      await call('ai.setKey', provider.id, key)
      await call('ai.test', provider.id)
      toast(`${provider.name} answered. Now I can think.`)
      next()
    } catch (error) {
      setProblem((error as Error).message)
    }
  })
  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        void save()
      }}
    >
      <p className="mb-3 text-ink-2">
        With one from Sarvam I hear and speak Hindi, Hinglish and nine more languages:{' '}
        <WebLink url={providers[0]!.keyPage}>open indus.sarvam.ai</WebLink>, sign in, create a key and paste it here. A Groq, Gemini or
        Claude key works too.
      </p>
      <div className="flex gap-2">
        <TextInput
          aria-label="AI key"
          type="password"
          autoFocus
          autoComplete="off"
          placeholder="Paste it here"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          className="h-11! min-w-0"
        />
        <Button look="solid" type="submit" className="h-11!" busy={saving} disabled={!key.trim()}>
          Try it
        </Button>
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-late">
          {problem} It is saved, so you can also go on and look at it later in Settings.
        </p>
      )}
      <p className="mt-3 text-sm text-ink-3">
        It is kept encrypted on this computer. Without one I still look after your tasks, notes and plan, but I cannot understand what
        you say.
      </p>
    </form>
  )
}

const YES = /\b(yes|yeah|yep|sure|ok|okay|please|of course|go ahead|haan?)\b/i
const NO = /\b(no|nope|not|never|don['’]?t|nahi)\b/i

/** Yes or no by click, by the keys Y and N, or spoken. */
function YesNo({ yes, no, save, next, setMood, children }: Asking & {
  yes: string
  no: string
  save: (yes: boolean) => Partial<Settings>
  children: ReactNode
}) {
  const [answer] = useAction(async (agreed: boolean) => {
    if (await saveSettings(save(agreed))) next()
  })
  useEffect(() => {
    const onKey = ({ key, ctrlKey, altKey, metaKey }: KeyboardEvent) => {
      if (ctrlKey || altKey || metaKey) return
      if (key.toLowerCase() === 'y') void answer(true)
      if (key.toLowerCase() === 'n') void answer(false)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [answer])
  return (
    <>
      <p className="text-ink-2">{children}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button className="h-11! px-5! text-base!" onClick={() => void answer(true)}>
          {yes}
        </Button>
        <Button className="h-11! px-5! text-base!" onClick={() => void answer(false)}>
          {no}
        </Button>
        <Speak
          setMood={setMood}
          onText={(spoken) => {
            if (NO.test(spoken)) void answer(false)
            else if (YES.test(spoken)) void answer(true)
            else toast(`I heard “${spoken}”. Is that a yes or a no?`)
          }}
        />
      </div>
      <p className="mt-3 text-sm text-ink-3">You can change it at any time in Settings.</p>
    </>
  )
}

const RECENT = 60 * 24 * 60 * 60_000

function ProjectsAnswer({ settings, next, chosen, setChosen }: Asking) {
  const now = useNow()
  const [found, setFound] = useState<FoundRepo[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [look, looking] = useAction(async () => {
    setProblem(null)
    try {
      const repos = await call('projects.discover')
      setFound(repos)
      const since = Date.now() - RECENT
      setChosen(repos.filter(({ lastCommitAt }) => lastCommitAt !== null && lastCommitAt > since))
    } catch (error) {
      setProblem((error as Error).message)
    }
  })
  useEffect(() => {
    if (settings.projectsRoot) void look()
  }, [settings.projectsRoot, look])
  const [choose, choosing] = useAction(async () => {
    const projectsRoot = await call('app.pickFolder')
    if (projectsRoot) await saveSettings({ projectsRoot })
  })
  const [build, building] = useAction(async () => {
    await addRepos(chosen)
    setChosen([])
    next()
  })
  const picked = useMemo(() => new Set(chosen.map(({ path }) => path)), [chosen])
  const toggle = (repo: FoundRepo) =>
    setChosen(picked.has(repo.path) ? chosen.filter(({ path }) => path !== repo.path) : [...chosen, repo])

  return (
    <>
      {!found && <p className="mb-4 text-ink-2">Show me the folder, and every repository in it can become a house out here.</p>}
      {looking && <p role="status" className="mb-4 text-ink-2">Looking around in {settings.projectsRoot}</p>}
      {problem && <p role="alert" className="mb-4 text-late">{problem}</p>}
      {found?.length === 0 && <p className="mb-4 text-ink-2">I see no Git folders in {settings.projectsRoot}. Try another one?</p>}
      {found && found.length > 0 && (
        <>
          <p className="mb-2.5 text-ink-2">
            {found.length === 1 ? 'I found one.' : `I found ${found.length}.`} Tap those you still work on, and watch.
          </p>
          <ul className="-mx-1 mb-4 flex max-h-[34vh] flex-wrap gap-2 overflow-y-auto p-1">
            {found.map((repo) => (
              <li key={repo.path} className="max-w-full">
                <button
                  type="button"
                  aria-pressed={picked.has(repo.path)}
                  title={`${repo.path}\n${repo.lastCommitAt ? `Last commit ${ago(repo.lastCommitAt, now)}` : 'No commits yet'}`}
                  onClick={() => toggle(repo)}
                  className={cx(
                    'handcut max-w-full truncate border-[1.5px] px-3 py-1.5 transition active:translate-y-px',
                    picked.has(repo.path) ? 'border-accent bg-accent text-sheet' : 'border-ink-3/50 bg-paper text-ink hover:border-ink',
                  )}
                >
                  {repo.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {chosen.length > 0 && (
          <Button look="solid" className="h-11!" busy={building} onClick={() => void build()}>
            {chosen.length === 1 ? 'Build this one' : `Build these ${chosen.length}`}
          </Button>
        )}
        {found ? (
          <TextButton disabled={choosing} onClick={() => void choose()}>
            Another folder
          </TextButton>
        ) : (
          <Button look="solid" className="h-11!" busy={choosing || looking} onClick={() => void choose()}>
            Choose the folder
          </Button>
        )}
      </div>
    </>
  )
}
