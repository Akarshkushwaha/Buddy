import koffi from 'koffi'

// Just enough COM to talk to Windows UI Automation: objects are pointers, and a method is its place in the vtable.

const ole32 = koffi.load('ole32.dll')
const oleaut32 = koffi.load('oleaut32.dll')

const CoInitializeEx = ole32.func('int32_t CoInitializeEx(void *reserved, uint32_t mode)')
const CoCreateInstance = ole32.func(
  'int32_t CoCreateInstance(const uint8_t *clsid, void *outer, uint32_t context, const uint8_t *iid, _Out_ void **object)',
)
const SysAllocString = oleaut32.func('void *SysAllocString(const char16_t *text)')
const SysFreeString = oleaut32.func('void SysFreeString(void *text)')
const SysStringLen = oleaut32.func('uint32_t SysStringLen(void *text)')
const VariantClear = oleaut32.func('int32_t VariantClear(uint8_t *variant)')

export type Pointer = bigint

const guid = (text: string): Buffer => {
  const [a, b, c, d, e] = text.split('-') as [string, string, string, string, string]
  const head = Buffer.alloc(8)
  head.writeUInt32LE(parseInt(a, 16), 0)
  head.writeUInt16LE(parseInt(b, 16), 4)
  head.writeUInt16LE(parseInt(c, 16), 6)
  return Buffer.concat([head, Buffer.from(d + e, 'hex')])
}

export function create(clsid: string, iid: string): Pointer {
  // Multithreaded, so that a call to a window never waits for messages this process does not pump.
  CoInitializeEx(null, 0)
  const out: [Pointer | null] = [null]
  const result: number = CoCreateInstance(guid(clsid), null, 1, guid(iid), out)
  if (result < 0 || !out[0]) throw new ComError(result, 'CoCreateInstance')
  return out[0]
}

export class ComError extends Error {
  readonly code: number
  constructor(code: number, method: string) {
    super(`${method} failed: 0x${(code >>> 0).toString(16)}`)
    this.code = code >>> 0
  }
}

const find = (object: Pointer, slot: number): Pointer =>
  koffi.decode(koffi.decode(object, 'void *') as Pointer, slot * 8, 'void *') as Pointer

/** Describes the method at a place in the vtable. The returned function throws when Windows reports an error. */
export function method(name: string, slot: number, args: string[] = []): (self: Pointer, ...given: unknown[]) => void {
  const type = koffi.proto('int32_t', ['void *', ...args])
  return (self, ...given) => {
    const result: number = koffi.call(find(self, slot), type, self, ...given)
    if (result < 0) throw new ComError(result, name)
  }
}

/** A method whose last argument receives a pointer; null stays null. */
export function getter(name: string, slot: number, args: string[] = []): (self: Pointer, ...given: unknown[]) => Pointer | null {
  const call = method(name, slot, [...args, '_Out_ void **'])
  return (self, ...given) => {
    const out: [Pointer | null] = [null]
    call(self, ...given, out)
    return out[0] || null
  }
}

/** A method whose last argument receives a whole number or a BOOL. */
export function number(name: string, slot: number): (self: Pointer) => number {
  const call = method(name, slot, ['_Out_ int32_t *'])
  return (self) => {
    const out: [number] = [0]
    call(self, out)
    return out[0]
  }
}

/** A method whose last argument receives a string, cut to `limit` characters. */
export function text(name: string, slot: number, args: string[] = []): (self: Pointer, limit: number, ...given: unknown[]) => string {
  const get = getter(name, slot, args)
  return (self, limit, ...given) => {
    const pointer = get(self, ...given)
    if (!pointer) return ''
    try {
      return read(pointer, limit)
    } finally {
      SysFreeString(pointer)
    }
  }
}

function read(string: Pointer, limit: number): string {
  const length = Math.min(SysStringLen(string) as number, limit)
  if (length === 0) return ''
  // Not koffi.view: Electron does not allow memory from outside in a buffer.
  const units = Uint16Array.from(koffi.decode(string, 'uint16_t', length) as number[])
  return Buffer.from(units.buffer).toString('utf16le')
}

const release = koffi.proto('uint32_t', ['void *'])
export const free = (object: Pointer | null): void => {
  if (object) koffi.call(find(object, 2), release, object)
}

/** Runs the work with a COM string that is freed afterwards. */
export function withString<T>(value: string, work: (string: Pointer) => T): T {
  const string: Pointer = SysAllocString(value)
  try {
    return work(string)
  } finally {
    SysFreeString(string)
  }
}

const EMPTY = 24
/** A method (property ID, VARIANT *) that answers a boolean, a whole number or a string. Anything else is null. */
export function variant(name: string, slot: number): (self: Pointer, property: number, limit?: number) => boolean | number | string | null {
  const call = method(name, slot, ['int32_t', '_Out_ uint8_t *'])
  return (self, property, limit = 400) => {
    const buffer = Buffer.alloc(EMPTY)
    call(self, property, buffer)
    try {
      const kind = buffer.readUInt16LE(0)
      if (kind === 11) return buffer.readInt16LE(8) !== 0
      if (kind === 3) return buffer.readInt32LE(8)
      if (kind === 5) return buffer.readDoubleLE(8)
      if (kind === 8) {
        const string = buffer.readBigUInt64LE(8)
        return string ? read(string, limit) : ''
      }
      return null
    } finally {
      VariantClear(buffer)
    }
  }
}
