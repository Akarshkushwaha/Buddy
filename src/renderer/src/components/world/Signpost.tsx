import type { View } from '@shared/api'
import type { Settings } from '@shared/types'
import { call } from '../../lib/api'
import { navigate, place } from '../../lib/nav'
import { readable } from '../settings/hotkeys'
import { cx } from '../ui'
import { lit } from './lit'

export const signs: { view: View; label: string }[] = [
  { view: 'today', label: 'Today' },
  { view: 'tasks', label: 'Tasks' },
  { view: 'projects', label: 'Projects' },
  { view: 'notes', label: 'Notes' },
  { view: 'activity', label: 'Your time' },
  { view: 'settings', label: 'Settings' },
]

/** Sawn by hand: no two boards have the same outline. They point to the right and are turned round where needed. */
const boards = [
  { d: 'M5 5C44 2 98 4 146 3L170 19 148 35C98 33 48 36 4 34 6 24 3 14 5 5Z', tilt: -2, left: true, shift: 0 },
  { d: 'M3 4C50 5 104 2 150 5L168 18 146 34C104 36 50 32 6 35 3 25 6 14 3 4Z', tilt: 1.6, left: false, shift: 14 },
  { d: 'M6 3C52 6 100 3 147 4L171 20 150 34C96 35 52 33 3 33 6 22 4 13 6 3Z', tilt: -0.8, left: false, shift: 8 },
  { d: 'M4 6C46 3 102 5 149 3L167 17 147 35C100 32 46 36 5 33 3 23 6 15 4 6Z', tilt: 2.2, left: true, shift: 4 },
  { d: 'M5 4C48 6 96 3 146 5L170 19 149 33C100 35 50 34 4 35 5 25 3 13 5 4Z', tilt: -1.8, left: false, shift: 12 },
  { d: 'M4 5C50 3 100 5 148 3L169 18 147 34C98 36 48 33 6 34 4 24 5 14 4 5Z', tilt: 1, left: true, shift: 2 },
]

function Board({ index }: { index: number }) {
  const { view, label } = signs[index]!
  const { d, tilt, left, shift } = boards[index]!
  const open = place.use().view === view
  // An open sheet lies to the right, and its board turns to point at it.
  const turned = left && !open
  return (
    <button
      type="button"
      data-sign={view}
      aria-pressed={open}
      aria-keyshortcuts={String(index + 1)}
      title={`${label} (key ${index + 1})`}
      onClick={() => navigate(open ? null : view)}
      style={{ rotate: `${tilt}deg`, marginLeft: shift }}
      className="group/sign no-drag pointer-events-auto relative -mb-0.5 block h-10 w-44 origin-[50%_50%] rounded-lg transition-[rotate] duration-300 ease-toy hover:rotate-0!"
    >
      <svg
        viewBox="0 0 174 40"
        aria-hidden
        className={cx('absolute inset-0 size-full overflow-visible transition-transform duration-350 ease-toy', turned && '-scale-x-100')}
      >
        <path d={d} transform="translate(2 4)" fill="var(--shade)" opacity=".35" />
        <path d={d} fill={lit('#b87b42')} transform="translate(0 2.5)" />
        <path d={d} fill={open ? 'var(--marigold)' : lit('#f0c78d')} className="transition-[fill] group-hover/sign:brightness-108" />
        <path d="M14 11c30-1.5 52 1 84-.4M40 28.5c30 1 60-1 92 .2" stroke={open ? 'var(--marigold-deep)' : lit('#c98d4f')} strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".55" />
      </svg>
      <span className="relative flex h-full items-center gap-2 pr-6 pb-0.5 pl-6 text-[#2a1830]">
        <span className="sign text-lg leading-none">{label}</span>
        <span aria-hidden className="ml-auto grid size-5 place-items-center rounded-full bg-[#fff6e2] text-xs leading-none font-bold">
          {index + 1}
        </span>
      </span>
    </button>
  )
}

/** The way to everything that is written down, standing at the edge of the town. */
export function Signpost({ settings }: { settings: Settings }) {
  return (
    <nav aria-label="Signpost" className="pointer-events-none absolute bottom-0 left-6 w-52">
      <svg viewBox="0 0 208 372" aria-hidden className="absolute bottom-0 left-0 w-full overflow-visible">
        <circle cx="104" cy="14" r="62" fill="url(#lantern)" style={{ opacity: 'var(--lamps)' }} />
        <defs>
          <radialGradient id="lantern">
            <stop offset="0" stopColor="#ffd98a" stopOpacity=".85" />
            <stop offset=".45" stopColor="#ffb95c" stopOpacity=".28" />
            <stop offset="1" stopColor="#ffb95c" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path d="M96 28C97 150 95 260 94 380h22C115 260 113 150 114 28Z" fill={lit('#b87b42')} />
        <path d="M107 28c1 122 2 232 3 352h6C115 260 113 150 114 28Z" fill={lit('#8d5a30')} />
        <path d="M93 30c7-3.5 17-3.5 24 0l-2.5 6h-19Z" fill={lit('#8d5a30')} />
        <path d="M97 3h15l3 24c-7 2.5-14 2.5-21 0Z" fill="color-mix(in srgb, #ffe3a1 calc(35% + var(--lamps) * 65%), #cfe3df)" />
        <path d="M92 4.5C98-3 111-3 117 4.5 109 7 100 7 92 4.5ZM96 27c5 1.6 12 1.6 17 0" fill={lit('#5d3a4a')} stroke={lit('#5d3a4a')} strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      <div className="relative pt-11">
        {signs.map(({ view }, index) => (
          <Board key={view} index={index} />
        ))}
      </div>
      <button
        type="button"
        onClick={() => void call('buddy.listen').catch(() => {})}
        className="voice pointer-events-auto relative mt-3 mb-4 ml-5 block w-40 -rotate-2 bg-sheet px-3 pt-3 pb-2 text-left text-sm leading-tight text-ink shadow-[0_3px_0_color-mix(in_srgb,var(--shade)_35%,transparent)] transition-[rotate] duration-300 ease-toy hover:rotate-0"
      >
        <span aria-hidden className="absolute -top-1.5 left-1/2 size-3 rounded-full bg-[#14b8a6] shadow-[inset_-2px_-2px_0_rgb(0_0_0/0.18)]" />
        {settings.wakeWord ? 'Say “Hey Buddy”, or press' : 'Talk to me: press'} <span className="whitespace-nowrap">{readable(settings.talkHotkey)}</span>
      </button>
    </nav>
  )
}
