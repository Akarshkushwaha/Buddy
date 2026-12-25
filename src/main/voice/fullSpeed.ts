import koffi from 'koffi'

const POWER_THROTTLING = 4
const VERSION = 1
const EXECUTION_SPEED = 1

/**
 * Windows saves power on programs that are not in front, and Buddy hardly ever is. His sentences then take seven times as
 * long: five seconds instead of 0.7. This asks for full speed, for this process alone.
 */
export function fullSpeed(): void {
  const kernel32 = koffi.load('kernel32.dll')
  const State = koffi.struct({ Version: 'uint32', ControlMask: 'uint32', StateMask: 'uint32' })
  const currentProcess = kernel32.func('GetCurrentProcess', 'void *', [])
  const set = kernel32.func('SetProcessInformation', 'bool', ['void *', 'int', koffi.pointer(State), 'uint32'])
  const done = set(currentProcess(), POWER_THROTTLING, { Version: VERSION, ControlMask: EXECUTION_SPEED, StateMask: 0 }, koffi.sizeof(State))
  if (!done) console.error('Windows did not allow full speed for the voice.')
}
