import type { ProjectOverview, TodayView } from '@shared/types'
import { navigate } from '../../lib/nav'
import { cx } from '../ui'
import { sayNow } from './say'

const sizeOf = (length: number) => (length <= 40 ? 'text-3xl' : length <= 84 ? 'text-[2.125rem]' : 'text-[1.625rem]')

/** What to do now, written across the sky. */
export function Headline({ view, projects }: { view: TodayView; projects: ProjectOverview[] }) {
  const { lead, words, more } = sayNow(view, new Map(projects.map((project) => [project.id, project])))
  return (
    <button
      type="button"
      onClick={() => navigate('today')}
      title="Open today"
      className="voice no-drag relative isolate block max-w-full rounded-lg text-left text-(--sky-ink)"
    >
      {/* A patch of haze in the colours of the sky, only as dense as the words need at this hour. */}
      <span
        aria-hidden
        className="absolute -inset-x-28 -inset-y-20 -z-10"
        style={{
          background:
            'radial-gradient(closest-side, color-mix(in srgb, var(--sky-cloud) var(--sky-cloud-share), transparent) 55%, transparent)',
        }}
      />
      <span key={words} className={cx('line-clamp-3 animate-[settle_480ms_ease-out] pb-1 leading-[1.12] text-balance wrap-anywhere', sizeOf(words.length))}>
        {lead && <span className="font-[420]">{lead} </span>}
        {words}
      </span>
      {more && <span className="mt-1 line-clamp-2 text-xl leading-snug font-[520] wrap-anywhere">{more}</span>}
    </button>
  )
}
