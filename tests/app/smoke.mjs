// Drives the built app the way a person would, hidden and on a temporary database.
//   npm run test:app        (pictures land in tests/app/output)
//   BUDDY_EXE=dist/win-unpacked/Buddy.exe node tests/app/smoke.mjs        the same for the packaged app
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import electronPath from 'electron'
import { _electron as electron } from 'playwright-core'

const output = 'tests/app/output'
const packaged = process.env.BUDDY_EXE
const data = mkdtempSync(join(tmpdir(), 'buddy-test-'))
mkdirSync(output, { recursive: true })
const problems = []
/** Without a graphics card, the 3D scenes block their window for minutes. There everything runs but the painting, and no pictures are taken. */
const slow = Boolean(process.env.CI)
// Windows' own substitute for a graphics card can take minutes to prepare a scene.
const args = [...(slow ? ['--disable-gpu', '--enable-unsafe-swiftshader'] : []), ...(packaged ? [] : ['.'])]
/** How long something may take, in milliseconds on a normal computer. */
const patience = (ms) => (slow ? ms * 4 : ms)
const paintNothing = () => {
  const gl = WebGL2RenderingContext.prototype
  const skipped = ['compileShader', 'linkProgram', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']
  for (const name of skipped) gl[name] = () => {}
  const ask = gl.getProgramParameter
  gl.getProgramParameter = function (program, what) {
    return what === gl.LINK_STATUS || ask.call(this, program, what)
  }
}
const picture = async (page, name, options) => {
  if (!slow) await page.screenshot({ path: `${output}/${name}.png`, ...options })
}

/** A page with a release that is not what it says it is, for the packaged app. */
const releases = createServer((request, response) => {
  const file = 'Buddy-Setup-99.0.0.exe'
  if (request.url.startsWith('/latest.yml')) {
    const sha512 = Buffer.alloc(64).toString('base64')
    return response.end(`version: 99.0.0\nfiles:\n  - url: ${file}\n    sha512: ${sha512}\n    size: 9\npath: ${file}\nsha512: ${sha512}\nreleaseDate: '2026-01-01T00:00:00.000Z'\n`)
  }
  if (request.url === `/${file}`) return response.end('not Buddy')
  response.writeHead(404).end()
})
await new Promise((resolve) => releases.listen(0, '127.0.0.1', resolve))
releases.unref()

async function start() {
  const app = await electron.launch({
    executablePath: packaged ?? electronPath,
    args,
    env: { ...process.env, BUDDY_TEST: '1', BUDDY_DATA_DIR: data, BUDDY_UPDATES: `http://127.0.0.1:${releases.address().port}/` },
  })
  const running = app.process()
  running.stderr.on('data', (data) => {
    if (/Error in the main process|UnhandledPromise/.test(String(data))) problems.push(String(data).trim())
  })
  const ended = new Promise((resolve) => running.once('exit', resolve))
  /** Waits for one of the app's windows and listens to its errors. */
  const opened = async (address) => {
    for (;;) {
      const window = app.windows().find((candidate) => candidate.url().includes(address))
      if (!window) await app.waitForEvent('window')
      else {
        window.on('pageerror', (error) => problems.push(`${address}: ${error.message}`))
        window.on('console', (message) => message.type() === 'error' && problems.push(`${address}: ${message.text()}`))
        return window
      }
    }
  }
  app.context().setDefaultTimeout(patience(30_000))
  if (slow) await app.context().addInitScript(paintNothing)
  const body = await opened('/buddy.html')
  if (slow) await body.evaluate(paintNothing)
  const bubble = await opened('about:blank')
  // A window opened by a page has no size of its own while it is only drawn in memory.
  await bubble.setViewportSize({ width: 340, height: 400 })
  const call = async (name, ...args) => {
    const result = await body.evaluate(([n, a]) => window.buddy.call(n, a), [name, args])
    if (!result.ok) throw new Error(`${name}: ${result.error}`)
    return result.value
  }
  const town = async (to) => {
    await call('town.open', to)
    const window = await opened('/index.html')
    await window.waitForSelector('#root > *')
    return window
  }
  return { app, running, ended, body, bubble, call, town }
}

const step = async (name, work) => {
  try {
    await work()
  } catch (error) {
    console.error(`failed: ${name}\nerrors in the app: ${problems.join('\n') || 'none'}`)
    throw error
  }
  console.log('ok ', name)
}

async function until(what, check, seconds = 15) {
  const end = Date.now() + patience(seconds * 1000)
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  assert.fail(`waited ${seconds} s for ${what}`)
}

/** Answers in place of Groq: first with a tool call, then with a sentence. */
const fakeAi = (app) =>
  app.evaluate(() => {
    const real = globalThis.fetch
    globalThis.fetch = async (address, options) => {
      const url = String(address?.url ?? address)
      if (!url.includes('/chat/completions')) return real(address, options)
      const { messages } = JSON.parse(options.body)
      const acted = messages.at(-1).role === 'tool'
      const input = { tasks: [{ title: 'Fix the refund bug' }] }
      const message = acted
        ? { role: 'assistant', content: 'The refund bug is on your list.' }
        : {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'one', type: 'function', function: { name: 'add_tasks', arguments: JSON.stringify(input) } }],
          }
      const reply = { id: 'x', object: 'chat.completion', choices: [{ index: 0, message, finish_reason: acted ? 'stop' : 'tool_calls' }] }
      return new Response(JSON.stringify(reply), { headers: { 'content-type': 'application/json' } })
    }
  })

/** Writes down all that appears in his bubble. It closes after a moment, and a slow computer would look too late. */
async function watchBubble(bubble) {
  await bubble.evaluate(() => {
    window.appeared ??= []
    if (window.watching) return
    window.watching = new MutationObserver(() => {
      const text = document.querySelector('[role=status]')?.innerText
      if (text && text !== window.appeared.at(-1)) window.appeared.push(text)
    })
    window.watching.observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  return (...words) => bubble.evaluate((words) => window.appeared.some((text) => words.every((word) => text.includes(word))), words)
}

let buddy = await start()
try {
  await step('at the first start the town opens for the first meeting and he is not on the desktop yet', async () => {
    const meeting = await buddy.town()
    assert.equal((await buddy.call('settings.get')).onboarded, false)
    assert.equal((await buddy.call('buddy.pose')).visible, false)
    await meeting.getByRole('textbox', { name: 'Your name' }).waitFor({ timeout: patience(15_000) })
    await picture(meeting, 'first-meeting')
  })

  await step('at the first meeting he says each question once and is quiet when the user speaks or it ends', async () => {
    const meeting = await buddy.town()
    const said = []
    await meeting.exposeFunction('noteTurn', (turn, says) => !said.some((one) => one.turn === turn) && said.push({ turn, says }))
    await meeting.evaluate(() => window.buddy.on('buddy', ({ activity, says, turn }) => activity === 'talking' && window.noteTurn(turn, says)))
    // With a key for speech there is a button to speak. No microphone is opened: the page only notes what he did when asked for it.
    await buddy.call('ai.setKey', 'groq', 'not-a-real-key')
    await meeting.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        window.atMicrophone = (await window.buddy.call('buddy.state', [])).value.activity
        throw new DOMException('A test has no microphone', 'NotFoundError')
      }
    })
    // He speaks only for a moment, which a slow computer can miss by asking what he is doing.
    const talking = (words) => until(`"${words}"`, () => said.some(({ says }) => says.includes(words)))
    const skip = () => meeting.getByRole('button', { name: 'Skip this' }).click()
    await skip()
    await talking('I need a key')
    await skip()
    await talking('Hey Buddy')
    await meeting.getByRole('button', { name: 'Speak', exact: true }).click()
    await until('the microphone', () => meeting.evaluate(() => window.atMicrophone !== undefined))
    assert.equal(await meeting.evaluate(() => window.atMicrophone), 'idle')
    for (const words of ['use your apps', 'where your time goes', 'keep your projects', 'on your mind']) {
      await skip()
      await talking(words)
    }
    await meeting.getByRole('button', { name: 'Later, show me the town' }).click()
    await until('the end of the meeting', async () => (await buddy.call('settings.get')).onboarded)
    assert.equal((await buddy.call('buddy.state')).activity, 'idle')
    const refused = await meeting.evaluate(() => window.buddy.call('buddy.say', ['Hello']))
    assert.equal(refused.ok, false)
    assert.equal(new Set(said.map(({ says }) => says)).size, said.length, `said twice: ${JSON.stringify(said)}`)
    assert.equal(said.length, 6)
    await buddy.call('settings.set', { name: 'Sam', onboarded: true, dayStart: '00:00', dayEnd: '23:59', checkInMin: 0 })
  })

  await step('then he stands on the taskbar', async () => {
    await until('Buddy to appear', async () => {
      const { visible, gait } = await buddy.call('buddy.pose')
      return visible && gait === 'stand'
    })
    const { bounds, area } = await buddy.app.evaluate(({ BrowserWindow, screen }) => ({
      bounds: BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().includes('/buddy.html')).getBounds(),
      area: screen.getPrimaryDisplay().workArea,
    }))
    assert.ok(bounds.y < area.y + area.height && bounds.y + bounds.height > area.y + area.height, 'his soles are on the taskbar')
    assert.ok(bounds.x + bounds.width <= area.x + area.width + 60)
    await picture(buddy.body, 'buddy', { omitBackground: true })
  })

  await step('a typed request is done and he tells about it in his bubble', async () => {
    await fakeAi(buddy.app)
    await buddy.call('ai.setKey', 'groq', 'not-a-real-key')
    await buddy.call('buddy.type', true)
    const appeared = await watchBubble(buddy.bubble)
    const field = buddy.bubble.getByRole('textbox', { name: 'Tell Buddy' })
    await field.fill('Put the refund bug on my list')
    await field.press('Enter')
    await until('his answer in the bubble', () => appeared('The refund bug is on your list.', 'Added "Fix the refund bug"'))
    await picture(buddy.bubble, 'bubble', { omitBackground: true })
    assert.deepEqual((await buddy.call('tasks.list')).map((task) => task.title), ['Fix the refund bug'])
    await buddy.bubble.getByRole('status').waitFor({ state: 'detached', timeout: patience(20_000) })
  })

  await step('clicks reach him and nothing beside him', async () => {
    const touches = (x, y) =>
      buddy.app.evaluate(
        async ({ BrowserWindow }, [px, py]) => {
          const window = BrowserWindow.getAllWindows().find((candidate) => candidate.webContents.getURL().includes('/buddy.html'))
          const original = window.setIgnoreMouseEvents.bind(window)
          let ignores = null
          window.setIgnoreMouseEvents = (on) => {
            ignores = on
            original(on)
          }
          const point = { x: px, y: py }
          window.webContents.send('pointer', { body: point, bubble: { x: -500, y: -500 } })
          const end = Date.now() + 10_000
          while (ignores === null && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 50))
          delete window.setIgnoreMouseEvents
          return ignores === null ? null : !ignores
        },
        [x, y],
      )
    assert.equal(await touches(100, 150), true, 'on his body the window takes the mouse')
    assert.equal(await touches(4, 4), false, 'in the empty corner clicks go through')
  })

  await step('the town opens, and every sheet in it', async () => {
    await buddy.call('projects.create', { name: 'Ledgerline', goal: 'Ten paying users', repoPath: process.cwd() })
    await buddy.call('notes.create', { title: 'Launch checklist', markdown: '- [ ] Terms page' })
    const town = await buddy.town()
    await town.waitForTimeout(2500)
    await picture(town, 'town')
    for (const [index, name] of ['Today', 'Tasks', 'Projects', 'Notes', 'Your time', 'Settings'].entries()) {
      await town.getByRole('button', { name, exact: true }).first().click()
      await town.waitForTimeout(700)
      await picture(town, `${index + 1}-${name.toLowerCase().replace(' ', '-')}`)
      await town.keyboard.press('Escape')
      await town.waitForTimeout(400)
    }
  })

  await step('every page of the settings opens', async () => {
    const town = await buddy.town({ view: 'settings' })
    const sheet = town.getByRole('region', { name: 'Settings' })
    const pages = await sheet.locator('li button .voice').allInnerTexts()
    assert.ok(pages.length >= 9, `only ${pages.length} pages`)
    for (const page of pages) {
      await sheet.locator('li button', { hasText: page }).first().click()
      await sheet.getByRole('heading', { name: page, exact: true }).waitFor({ timeout: patience(5000) })
      await sheet.getByRole('button', { name: 'All settings' }).click()
      await sheet.getByRole('heading', { name: 'Settings', exact: true }).waitFor({ timeout: patience(5000) })
    }
    await town.keyboard.press('Escape')
  })

  await step(packaged ? 'he finds a new version and refuses it when it was tampered with' : 'only the installed app looks for updates', async () => {
    const { state, version } = await buddy.call('update.status')
    assert.match(version, /^\d+\.\d+\.\d+$/)
    if (!packaged) return assert.equal(state, 'off')
    await buddy.call('update.look')
    const found = await buddy.call('update.status')
    assert.equal(found.state, 'found')
    assert.equal(found.next, '99.0.0')
    await buddy.call('update.install')
    await until('the refusal', async () => (await buddy.call('update.status')).problem !== null, 30)
    assert.equal((await buddy.call('update.status')).state, 'found')
  })

  await step('a project folder is read with Git', async () => {
    await buddy.call('projects.scan')
    const [project] = await buddy.call('projects.list')
    assert.equal(project.git.error, null)
    assert.ok(project.git.lastCommitAt > 0)
  })

  await step('he walks up and says a due reminder himself, once', async () => {
    const said = []
    await buddy.body.exposeFunction('noteState', (says) => says?.includes('Call the bank') && said.push(says))
    await buddy.body.evaluate(() => window.buddy.on('buddy', ({ activity, says }) => activity === 'talking' && window.noteState(says)))
    const appeared = await watchBubble(buddy.bubble)
    await buddy.call('tasks.create', { title: 'Call the bank', remindAt: Date.now() - 1000 })
    await until('the reminder in his bubble', () => appeared('Call the bank'), 45)
    assert.ok(said.length > 0)
    assert.ok(!existsSync(join(data, 'notifications.log')), 'no Windows notification on top of it')
  })

  await step('a place in the town can be opened from outside', async () => {
    const task = (await buddy.call('tasks.list')).find(({ title }) => title === 'Call the bank')
    const town = await buddy.town({ view: 'tasks', id: task.id })
    await town.locator('dialog[open]').waitFor()
    assert.equal(await town.locator('dialog[open] input').first().inputValue(), 'Call the bank')
    await town.keyboard.press('Escape')
  })

  await step('windows cannot reach Node or leave the app', async () => {
    const seen = await buddy.body.evaluate(() => [typeof window.require, typeof window.process, Object.keys(window.buddy).join()])
    assert.deepEqual(seen, ['undefined', 'undefined', 'call,on'])
    const unknown = await buddy.body.evaluate(() => window.buddy.call('constructor', []))
    assert.equal(unknown.ok, false)
    const fromBubble = await buddy.bubble.evaluate(() => window.buddy?.call('settings.get', []).then(() => 'answered', () => 'refused'))
    assert.notEqual(fromBubble, 'answered')
  })

  await step('everything is still there after a restart, even words typed just before quitting', async () => {
    const [{ id }] = await buddy.call('notes.list')
    const town = await buddy.town({ view: 'notes', id })
    await town.locator('[contenteditable=true]').last().click()
    await town.keyboard.press('Control+End')
    await town.keyboard.type(' and refunds')
    await buddy.app.close()
    buddy = await start()
    const titles = (await buddy.call('tasks.list')).map((task) => task.title).sort()
    assert.deepEqual(titles, ['Call the bank', 'Fix the refund bug'])
    assert.equal((await buddy.call('settings.get')).name, 'Sam')
    const [note] = await buddy.call('notes.list')
    assert.match(note.preview, /Terms page and refunds/)
  })

  await step('he hides when told to and comes back when called', async () => {
    const seen = async () => (await buddy.call('buddy.pose')).visible
    await buddy.call('buddy.tell', 'go away')
    await until('Buddy to hide', async () => !(await seen()))
    await new Promise((resolve) => setTimeout(resolve, 2500))
    assert.equal(await seen(), false, 'he stays away')
    await buddy.call('buddy.type', true)
    await until('Buddy to come back', seen)
    await buddy.call('buddy.type', false)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    assert.equal(await seen(), true, 'he stays')
  })

  /** He jumps down onto the taskbar when he comes back. The jump is short, so the app itself acts in the middle of it. */
  const inTheAir = async (what) => {
    await buddy.call('settings.set', { onboarded: false })
    await until('Buddy to go', async () => !(await buddy.call('buddy.pose')).visible)
    await buddy.app.evaluate(({ app, BrowserWindow }, what) => {
      const window = BrowserWindow.getAllWindows().find((candidate) => candidate.webContents.getURL().includes('/buddy.html'))
      const contents = window.webContents
      const send = contents.send.bind(contents)
      globalThis.jumped = false
      contents.send = (event, pose) => {
        send(event, pose)
        if (event !== 'pose' || !pose.visible || pose.still || globalThis.jumped) return
        globalThis.jumped = true
        setTimeout(() => (what === 'quit' ? app.quit() : window.destroy()), 50)
      }
    }, what)
    // The answer may get lost when the app is gone before it.
    await buddy.call('settings.set', { onboarded: true }).catch(() => {})
  }

  await step('his window can be destroyed while he moves', async () => {
    // With a second window the app does not quit by itself.
    await buddy.town()
    await inTheAir('destroy')
    await until('Buddy to jump', () => buddy.app.evaluate(() => globalThis.jumped))
    // Long enough for everything that looks after him to come round again.
    await new Promise((resolve) => setTimeout(resolve, 2500))
    assert.equal(buddy.running.exitCode, null, 'the app is still running')
    await buddy.app.close()
    assert.equal(await buddy.ended, 0)
  })

  await step('quitting while he moves leaves no error', async () => {
    buddy = await start()
    await inTheAir('quit')
    await until('the app to end', () => buddy.running.exitCode !== null)
    assert.equal(await buddy.ended, 0)
  })

  assert.deepEqual(problems, [], 'errors were logged')
  console.log('all good')
} finally {
  const { app, running, ended } = buddy
  await Promise.race([app.close().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5000))])
  running.kill()
  await ended
  try {
    // Windows holds on to the files for a moment after the last process has ended.
    rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  } catch (error) {
    console.warn(`The folder ${data} is left over: ${error.message}`)
  }
}
