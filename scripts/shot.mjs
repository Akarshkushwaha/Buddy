// Takes a picture of a preview page and reports anything the page logged as an error.
//   node scripts/shot.mjs http://localhost:5181/index.html#tasks out.png [--dark] [--size 1280x800] [--click "text"]...
import { chromium } from 'playwright-core'

const [url, out, ...flags] = process.argv.slice(2)
const value = (name) => flags.flatMap((flag, i) => (flag === name ? [flags[i + 1]] : []))
const [width, height] = (value('--size')[0] ?? '1280x800').split('x').map(Number)

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({
  viewport: { width, height },
  colorScheme: flags.includes('--dark') ? 'dark' : 'light',
})
page.on('console', (message) => message.type() === 'error' && console.log('console error:', message.text()))
page.on('pageerror', (error) => console.log('page error:', error.message))
await page.goto(url, { waitUntil: 'load' })
await page.waitForFunction(() => document.querySelector('#root')?.childElementCount > 0, null, { timeout: 20000 }).catch(() => console.log('nothing was drawn'))
await page.waitForTimeout(700)
for (const text of value('--click')) {
  await page.getByText(text, { exact: false }).first().click()
  await page.waitForTimeout(400)
}
await page.screenshot({ path: out })
await browser.close()
console.log('saved', out)
