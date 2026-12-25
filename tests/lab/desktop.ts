// A second Windows desktop, invisible to the user, where test apps can be clicked and typed into for real.
import koffi from 'koffi'

const user32 = koffi.load('user32.dll')
const kernel32 = koffi.load('kernel32.dll')
const CreateDesktopW = user32.func(
  'void *CreateDesktopW(const char16_t *name, void *device, void *mode, uint32_t flags, uint32_t access, void *security)',
)
const Startup = koffi.struct({
  size: 'uint32_t',
  reserved: 'void *',
  desktop: 'const char16_t *',
  rest: koffi.array('uint8_t', 80),
})
const Started = koffi.struct({ process: 'void *', thread: 'void *', pid: 'uint32_t', tid: 'uint32_t' })
const CreateProcessW = kernel32.func('CreateProcessW', 'int', [
  'void *', 'const char16_t *', 'void *', 'void *', 'int', 'uint32_t', 'void *', 'const char16_t *', koffi.pointer(Startup),
  koffi.out(koffi.pointer(Started)),
])
const ResumeThread = kernel32.func('uint32_t ResumeThread(void *thread)')
const TerminateProcess = kernel32.func('int TerminateProcess(void *process, uint32_t code)')
const CreateJobObjectW = kernel32.func('void *CreateJobObjectW(void *security, const char16_t *name)')
const SetInformationJobObject = kernel32.func(
  'int SetInformationJobObject(void *job, int kind, const uint8_t *limits, uint32_t size)',
)
const AssignProcessToJobObject = kernel32.func('int AssignProcessToJobObject(void *job, void *process)')
const TerminateJobObject = kernel32.func('int TerminateJobObject(void *job, uint32_t code)')
const CloseHandle = kernel32.func('int CloseHandle(void *handle)')
const GetLastError = kernel32.func('uint32_t GetLastError()')

const NAME = 'BuddyLab'
const ALL_ACCESS = 0x10000000
let desktop: bigint | null = null
let job: bigint | null = null

/**
 * Everything the lab starts belongs to this job. Windows ends the whole job when its last handle closes, and that happens
 * however this process ends, so a killed run leaves no browser behind.
 */
function openJob(): bigint {
  const created: bigint = CreateJobObjectW(null, null)
  const limits = Buffer.alloc(144)
  const KILL_ON_JOB_CLOSE = 0x2000
  limits.writeUInt32LE(KILL_ON_JOB_CLOSE, 16)
  const EXTENDED_LIMITS = 9
  if (!created || !SetInformationJobObject(created, EXTENDED_LIMITS, limits, limits.length)) {
    throw new Error(`Windows made no job (${GetLastError()}).`)
  }
  return created
}

const quoted = (arg: string) => (/[\s"]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg)

/** Starts a program on the hidden desktop. The desktop lives as long as this process. */
export function startHidden(program: string, args: string[] = []): void {
  desktop ??= CreateDesktopW(NAME, null, null, 0, ALL_ACCESS, null)
  if (!desktop) throw new Error(`Windows made no desktop (${GetLastError()}).`)
  job ??= openJob()
  const started = {} as { process: bigint; thread: bigint }
  const startup = { size: koffi.sizeof(Startup), desktop: `WinSta0\\${NAME}`, rest: new Uint8Array(80) }
  const SUSPENDED = 4
  const line = [program, ...args].map(quoted).join(' ')
  if (!CreateProcessW(null, line, null, null, 0, SUSPENDED, null, null, startup, started)) {
    throw new Error(`${program} did not start (${GetLastError()}).`)
  }
  if (!AssignProcessToJobObject(job, started.process)) {
    TerminateProcess(started.process, 1)
    throw new Error(`${program} could not be tied to the lab (${GetLastError()}).`)
  }
  ResumeThread(started.thread)
  CloseHandle(started.thread)
  CloseHandle(started.process)
}

export const stopHidden = (): void => {
  if (job) TerminateJobObject(job, 0)
}
