import koffi from 'koffi'
import type { Rect } from '../types'
import { free, method, type Pointer } from './com'
import { rectOf } from './windows'

const user32 = koffi.load('user32.dll')
const gdi32 = koffi.load('gdi32.dll')
const gdiplus = koffi.load('gdiplus.dll')
const ole32 = koffi.load('ole32.dll')

const GetDC = user32.func('void *GetDC(void *window)')
const ReleaseDC = user32.func('int ReleaseDC(void *window, void *dc)')
const PrintWindow = user32.func('int PrintWindow(void *window, void *dc, uint32_t flags)')
const CreateCompatibleDC = gdi32.func('void *CreateCompatibleDC(void *dc)')
const CreateCompatibleBitmap = gdi32.func('void *CreateCompatibleBitmap(void *dc, int width, int height)')
const SelectObject = gdi32.func('void *SelectObject(void *dc, void *object)')
const DeleteObject = gdi32.func('int DeleteObject(void *object)')
const DeleteDC = gdi32.func('int DeleteDC(void *dc)')
const SetStretchBltMode = gdi32.func('int SetStretchBltMode(void *dc, int mode)')
const PatBlt = gdi32.func('int PatBlt(void *dc, int x, int y, int width, int height, uint32_t how)')
const StretchBlt = gdi32.func(
  'int StretchBlt(void *to, int x, int y, int width, int height, void *from, int fx, int fy, int fw, int fh, uint32_t how)',
)
const GdiplusStartup = gdiplus.func('int GdiplusStartup(_Out_ uintptr_t *token, const uint8_t *input, void *output)')
const GdipCreateBitmapFromHBITMAP = gdiplus.func(
  'int GdipCreateBitmapFromHBITMAP(void *bitmap, void *palette, _Out_ void **image)',
)
const GdipSaveImageToStream = gdiplus.func(
  'int GdipSaveImageToStream(void *image, void *stream, const uint8_t *encoder, void *options)',
)
const GdipDisposeImage = gdiplus.func('int GdipDisposeImage(void *image)')
const CreateStreamOnHGlobal = ole32.func(
  'int32_t CreateStreamOnHGlobal(void *memory, int freeWithStream, _Out_ void **stream)',
)
const readStream = method('Read', 3, ['_Out_ uint8_t *', 'uint32_t', 'void *'])
const seekStream = method('Seek', 5, ['int64_t', 'uint32_t', '_Out_ uint64_t *'])

const JPEG = Buffer.from('01f47c55041ad3119a730000f81ef32e', 'hex')
const LONGEST_SIDE = 1280
const COPY = 0xcc0020
const BLACK = 0x42

let started = false
function startGdiplus(): void {
  if (started) return
  const input = Buffer.alloc(24)
  input.writeUInt32LE(1, 0)
  GdiplusStartup([0], input, null)
  started = true
}

/** A small picture of these windows only, even when others cover them. `hidden` places are painted black. */
export function photograph(windows: Pointer[], hidden: Rect[]): { jpeg: string; width: number; height: number } | null {
  startGdiplus()
  const frame = rectOf(windows[0]!)
  const scale = Math.min(1, LONGEST_SIDE / Math.max(frame.width, frame.height))
  const width = Math.round(frame.width * scale)
  const height = Math.round(frame.height * scale)
  if (width < 1 || height < 1) return null

  const screen: Pointer = GetDC(null)
  const canvas = (w: number, h: number) => {
    const dc: Pointer = CreateCompatibleDC(screen)
    const bitmap: Pointer = CreateCompatibleBitmap(screen, w, h)
    const before: Pointer = SelectObject(dc, bitmap)
    return {
      dc,
      bitmap,
      deselect: () => SelectObject(dc, before),
      remove: () => {
        DeleteDC(dc)
        DeleteObject(bitmap)
      },
    }
  }
  const small = canvas(width, height)
  try {
    const HALFTONE = 4
    SetStretchBltMode(small.dc, HALFTONE)
    for (const window of windows) {
      const rect = rectOf(window)
      const full = canvas(rect.width, rect.height)
      const WITH_GRAPHICS_CARD_CONTENT = 2
      PrintWindow(window, full.dc, WITH_GRAPHICS_CARD_CONTENT)
      const at = [(rect.x - frame.x) * scale, (rect.y - frame.y) * scale, rect.width * scale, rect.height * scale]
      const [x, y, w, h] = at.map(Math.round)
      StretchBlt(small.dc, x, y, w, h, full.dc, 0, 0, rect.width, rect.height, COPY)
      full.deselect()
      full.remove()
    }
    for (const rect of hidden) {
      const at = [(rect.x - frame.x) * scale, (rect.y - frame.y) * scale, rect.width * scale, rect.height * scale]
      const [x, y, w, h] = at.map(Math.round)
      PatBlt(small.dc, x, y, w, h, BLACK)
    }
    small.deselect()
    return { jpeg: encode(small.bitmap).toString('base64'), width, height }
  } finally {
    small.remove()
    ReleaseDC(null, screen)
  }
}

function encode(bitmap: Pointer): Buffer {
  const image: [Pointer | null] = [null]
  const stream: [Pointer | null] = [null]
  GdipCreateBitmapFromHBITMAP(bitmap, null, image)
  CreateStreamOnHGlobal(null, 1, stream)
  try {
    const problem: number = GdipSaveImageToStream(image[0], stream[0], JPEG, null)
    if (problem !== 0) throw new Error(`The picture could not be saved (${problem}).`)
    const size: [number] = [0]
    const HERE = 1
    seekStream(stream[0]!, 0, HERE, size)
    seekStream(stream[0]!, 0, 0, [0])
    const bytes = Buffer.alloc(Number(size[0]))
    readStream(stream[0]!, bytes, bytes.length, null)
    return bytes
  } finally {
    GdipDisposeImage(image[0])
    free(stream[0])
  }
}
