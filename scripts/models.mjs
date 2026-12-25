// Downloads what Buddy hears and speaks with into models/, which is not in git. Everything is pinned to a checksum.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const target = join(dirname(fileURLToPath(import.meta.url)), '..', 'models')
const releases = 'https://github.com/k2-fsa/sherpa-onnx/releases/download'
const kws = 'epoch-12-avg-2-chunk-16-left-64'

const downloads = [
  {
    what: 'the ears that know his name',
    url: `${releases}/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2`,
    sha256: 'f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a',
    files: {
      [`encoder-${kws}.int8.onnx`]: 'ears/encoder.onnx',
      [`decoder-${kws}.onnx`]: 'ears/decoder.onnx',
      [`joiner-${kws}.int8.onnx`]: 'ears/joiner.onnx',
      'tokens.txt': 'ears/tokens.txt',
      'README.md': 'ears/README.md',
    },
  },
  {
    what: 'his voice',
    url: `${releases}/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2`,
    sha256: '82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427',
    files: {
      'duration_predictor.int8.onnx': 'voice/duration_predictor.int8.onnx',
      'text_encoder.int8.onnx': 'voice/text_encoder.int8.onnx',
      'vector_estimator.int8.onnx': 'voice/vector_estimator.int8.onnx',
      'vocoder.int8.onnx': 'voice/vocoder.int8.onnx',
      'tts.json': 'voice/tts.json',
      'unicode_indexer.bin': 'voice/unicode_indexer.bin',
      'voice.bin': 'voice/voice.bin',
      LICENSE: 'voice/LICENSE-code.txt',
    },
  },
  {
    what: "the licence of his voice's model",
    url: 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/LICENSE',
    sha256: '0d944a9110fed9a9602d60e0423a272903e7bd21ab060490774efc77c2275e9f',
    file: 'voice/LICENSE-model.txt',
  },
  // Last, because the app takes this file as the sign that the ears are complete.
  {
    what: 'the ear that notices speech',
    url: `${releases}/asr-models/silero_vad.onnx`,
    sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
    file: 'ears/vad.onnx',
  },
]

const place = (path) => {
  const full = join(target, path)
  mkdirSync(dirname(full), { recursive: true })
  return full
}

/** Windows brings bsdtar, which reads bzip2. The tar of Git Bash would take "C:" for the name of a computer. */
const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'

function unpack(archive, files) {
  const folder = mkdtempSync(join(tmpdir(), 'buddy-models-'))
  try {
    const packed = join(folder, 'archive.tar.bz2')
    writeFileSync(packed, archive)
    const { status, stderr } = spawnSync(tar, ['-xf', packed, '-C', folder], { encoding: 'utf8' })
    if (status !== 0) throw new Error(`Unpacking failed: ${stderr}`)
    const [root] = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    for (const [from, to] of Object.entries(files)) copyFileSync(join(folder, root.name, from), place(to))
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

for (const { what, url, sha256, file, files } of downloads) {
  const wanted = file ? [file] : Object.values(files)
  if (wanted.every((path) => existsSync(join(target, path)))) {
    console.log(`Already there: ${what}`)
    continue
  }
  console.log(`Downloading ${what} ...`)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const found = createHash('sha256').update(bytes).digest('hex')
  if (found !== sha256) throw new Error(`${url} is not the expected file: its SHA-256 is ${found}`)
  if (file) writeFileSync(place(file), bytes)
  else unpack(bytes, files)
}

const size = readdirSync(target, { recursive: true }).reduce((sum, path) => {
  const entry = statSync(join(target, path))
  return sum + (entry.isFile() ? entry.size : 0)
}, 0)
console.log(`${Math.round(size / 1e6)} MB in ${target}`)
