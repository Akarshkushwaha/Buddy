import { describe, expect, test } from 'vitest'
import type { BuddyGait } from '@shared/types'
import {
  beside, BODY, BUBBLE, bubbleAt, chances, CLIMB_EDGE, CONTACT, createLegs, type Legs, MOUTH, type Neighbour, SPEED,
} from '../src/main/desktop/legs'
import * as frame from '../src/renderer/src/buddy/frame'

/** The laptop: 1280 × 720 CSS pixels with the taskbar at the bottom. */
const screen = { left: 0, top: 0, right: 1280, bottom: 672 }
const home = { x: 1150, y: 672 }
const window: Neighbour = { id: 7n, left: 300, top: 260, right: 900, bottom: 480 }

/** Lets time pass and notes every way of moving on the way. */
function run(legs: Legs, seconds: number, busy = false): BuddyGait[] {
  const seen: BuddyGait[] = []
  for (let t = 0; t < seconds; t += 1 / 60) {
    legs.step(1 / 60, busy)
    const { gait } = legs.pose()
    if (seen.at(-1) !== gait) seen.push(gait)
  }
  return seen
}

/** The largest step his window makes from one frame to the next, falls and runs included. */
function roughest(legs: Legs, seconds: number): number {
  let worst = 0
  for (let t = 0; t < seconds; t += 1 / 60) {
    const before = legs.corner()
    legs.step(1 / 60)
    const after = legs.corner()
    worst = Math.max(worst, Math.hypot(after.x - before.x, after.y - before.y))
  }
  return worst
}

describe('where he goes', () => {
  test('he stands beside the spot, never on it, with room for the bubble on the other side', () => {
    for (let x = 0; x <= 1280; x += 40) {
      for (let y = 0; y <= 672; y += 48) {
        const spot = { x, y }
        const feet = beside(spot, screen)
        const legs = createLegs(feet)
        const bubble = bubbleAt(legs.mouth(), screen, spot)
        const covers = spot.x > bubble.x && spot.x < bubble.x + BUBBLE.width && spot.y > bubble.y && spot.y < bubble.y + BUBBLE.height
        expect({ spot, onIt: Math.abs(feet.x - spot.x) < BODY.half, covers }).toEqual({ spot, onIt: false, covers: false })
        expect(feet.y).toBeLessThanOrEqual(screen.bottom)
        expect(bubble.x).toBeGreaterThanOrEqual(screen.left)
        expect(bubble.x + BUBBLE.width).toBeLessThanOrEqual(screen.right)
      }
    }
  })

  test('at home the bubble is on his left and grows upwards', () => {
    const legs = createLegs(home)
    expect(bubbleAt(legs.mouth(), screen, null)).toMatchObject({ side: 'left', grow: 'up' })
  })

  test('a maximized window offers no edge', () => {
    expect(chances({ left: 0, top: 0, right: 1280, bottom: 672 }, screen)).toEqual(['cling'])
    expect(chances(window, screen)).toEqual(['sit', 'hang'])
    expect(chances({ ...window, bottom: 560 }, screen)).toEqual(['sit', 'peek'])
  })
})

describe('how he gets there', () => {
  test('to a spot high up he runs, climbs and holds on until he is told otherwise', () => {
    const legs = createLegs(home)
    const spot = { x: 500, y: 300 }
    const target = beside(spot, screen)
    legs.workAt(target, spot, screen)
    expect(run(legs, 6)).toEqual(['run', 'climb'])
    expect(legs.soles()).toEqual(target)
    expect(legs.pose()).toMatchObject({ gait: 'climb', still: true, facing: -1 })
    legs.letGo(screen.bottom)
    expect(run(legs, 1)).toEqual(['fall', 'stand'])
    expect(legs.soles().y).toBe(672)
  })

  test('he climbs up a window, sits on its edge and jumps down again', () => {
    const legs = createLegs(home)
    legs.sitOn(window, 700, true, screen, 5)
    expect(run(legs, 20)).toEqual(['run', 'fall', 'climb', 'fall', 'walk', 'stand', 'sit', 'fall', 'stand'])
    expect(legs.soles().y).toBe(672)
  })

  test('hanging, his hands are on the lower edge; peeking, they are on the upper one, from behind', () => {
    const legs = createLegs(home)
    legs.hangFrom(window, 600, screen, 30)
    run(legs, 5)
    expect(legs.pose().gait).toBe('hang')
    expect(legs.grip()).toEqual({ x: 600, y: 480 })
    legs.peekOver({ ...window, bottom: 560 }, 600, screen, 30)
    expect(legs.behind()).toBe(true)
    run(legs, 8)
    expect(legs.pose().gait).toBe('peek')
  })

  test('his window never jumps, whatever he holds on to next', () => {
    const legs = createLegs(home)
    legs.sitOn(window, 700, true, screen, 1)
    expect(roughest(legs, 14)).toBeLessThan(30)
    legs.hangFrom(window, 600, screen, 1)
    expect(roughest(legs, 8)).toBeLessThan(30)
  })

  test('while he is talking he does not get up', () => {
    const legs = createLegs(home)
    legs.sitOn(window, 700, true, screen, 12)
    run(legs, 13)
    run(legs, 20, true)
    expect(legs.pose().gait).toBe('sit')
  })
})

describe('a window he is on', () => {
  const seated = () => {
    const legs = createLegs(home)
    legs.sitOn(window, 700, true, screen, 60)
    run(legs, 15)
    expect(legs.pose().gait).toBe('sit')
    return legs
  }

  test('takes him along when it moves', () => {
    const legs = seated()
    const before = legs.corner()
    legs.windowMoved({ left: 340, top: 230, right: 940, bottom: 450 }, screen)
    expect(legs.corner()).toEqual({ x: before.x + 40, y: before.y - 30 })
    run(legs, 1)
    expect(legs.pose().gait).toBe('sit')
  })

  test.each([
    ['is closed or minimized', null],
    ['is maximized', { left: 0, top: 0, right: 1280, bottom: 672 }],
    ['becomes too narrow for his seat', { ...window, right: 600 }],
  ])('drops him when it %s', (_, next) => {
    const legs = seated()
    legs.windowMoved(next, screen)
    expect(run(legs, 1.5)).toEqual(['fall', 'stand'])
    expect(legs.soles().y).toBe(672)
    expect(legs.on()).toBeNull()
  })
})

test('carried by the hood and let go over a title bar, he lands on it', () => {
  const legs = createLegs(home)
  legs.carryTo({ x: 700, y: 100 })
  run(legs, 1)
  expect(legs.pose()).toMatchObject({ carried: true })
  legs.drop(screen.bottom, { window, sit: true, seconds: 60 })
  run(legs, 1)
  expect(legs.pose()).toMatchObject({ gait: 'sit', carried: false })
  expect(legs.grip()).toEqual({ x: 700, y: 260 })
})

test('the numbers of his body are those he is drawn with', () => {
  expect({ CONTACT, MOUTH, CLIMB_EDGE, SPEED }).toEqual({
    CONTACT: frame.CONTACT, MOUTH: frame.MOUTH, CLIMB_EDGE: frame.CLIMB_EDGE, SPEED: frame.SPEED,
  })
  expect(frame.STAGE).toEqual({ width: BODY.width, height: BODY.height })
})
