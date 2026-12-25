// Puts Buddy's face (face.png) on the app icon and writes icon.png and icon.ico. Run it after changing the face:
//   node resources/render.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const folder = dirname(fileURLToPath(import.meta.url))

const face = `data:image/png;base64,${readFileSync(join(folder, 'face.png')).toString('base64')}`

/** His face before a warm sky, so that the dark hair shows on a dark taskbar too. Small sizes come closer to it. */
function draw(size) {
  const zoom = size <= 32 ? 1.12 : 1
  const wide = size * zoom
  const left = (size - wide) / 2 + size * 0.015
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#ffd9a0"/><stop offset="1" stop-color="#ff8f6b"/></linearGradient>
    <clipPath id="edge"><rect width="${size}" height="${size}" rx="${size * 0.23}"/></clipPath>
  </defs>
  <g clip-path="url(#edge)">
    <rect width="${size}" height="${size}" fill="url(#sky)"/>
    <image href="${face}" x="${left}" y="${size * (zoom === 1 ? 0.02 : 0)}" width="${wide}" height="${wide}"/>
  </g>
</svg>
`
}

/** Windows reads the small sizes as bitmaps: a header, rows from the bottom up in BGRA, and an unused mask. */
function bitmap(size, rgba) {
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8)
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4
      const to = ((size - 1 - y) * size + x) * 4
      pixels.set([rgba[from + 2], rgba[from + 1], rgba[from], rgba[from + 3]], to)
    }
  }
  return Buffer.concat([header, pixels, Buffer.alloc(Math.ceil(size / 32) * 4 * size)])
}

function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach(({ size, data }, i) => {
    const entry = 6 + i * 16
    // 0 stands for 256.
    header.writeUInt8(size % 256, entry)
    header.writeUInt8(size % 256, entry + 1)
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(data.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += data.length
  })
  return Buffer.concat([header, ...images.map(({ data }) => data)])
}

const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage()
const render = async (size) => {
  const { png, rgba } = await page.evaluate(
    async ([svg, size]) => {
      const image = new Image()
      image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
      const context = canvas.getContext('2d')
      context.drawImage(image, 0, 0)
      return {
        png: canvas.toDataURL('image/png').split(',')[1],
        rgba: Array.from(context.getImageData(0, 0, size, size).data),
      }
    },
    [draw(size), size],
  )
  return { png: Buffer.from(png, 'base64'), rgba }
}

const images = []
for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
  const { png, rgba } = await render(size)
  images.push({ size, data: size === 256 ? png : bitmap(size, rgba) })
}
writeFileSync(join(folder, 'icon.png'), (await render(512)).png)
writeFileSync(join(folder, 'icon.ico'), ico(images))
await browser.close()
