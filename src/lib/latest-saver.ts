/**
 * Saves the newest value, one write at a time.
 *
 * Moves on Live show at once and are saved behind the scenes. Pressing again
 * while a save is running never waits and never gets lost: the newest position
 * goes out as soon as the running save finishes. Positions in between are
 * skipped, since only where we ended up matters, and writes cannot arrive out
 * of order because there is never more than one in flight.
 */
export interface LatestSaver<T> {
  push(value: T): void
  /** Drop anything unsaved: someone else has moved on since. */
  cancel(): void
  /** True while a move of ours has not reached the server yet. */
  busy(): boolean
}

export function createLatestSaver<T>(
  send: (value: T) => Promise<boolean>,
  opts: {
    /** Waits before each retry of a failed save; then it gives up. */
    retryDelays?: number[]
    onSettled?: (ok: boolean) => void
  } = {},
): LatestSaver<T> {
  const delays = opts.retryDelays ?? [500, 1500, 3000]
  let pending: { value: T } | null = null
  let running = false
  let wake: (() => void) | null = null

  const pause = (ms: number) => new Promise<void>(resolve => {
    const t = setTimeout(done, ms)
    function done() { clearTimeout(t); wake = null; resolve() }
    wake = done // a new press or a cancel ends the wait early
  })

  async function run() {
    running = true
    let failures = 0
    let ok = true
    while (pending) {
      const job: { value: T } = pending
      ok = await send(job.value).catch(() => false)
      if (pending !== job) { failures = 0; continue } // newer press, or cancelled
      if (ok || failures >= delays.length) { pending = null; break }
      await pause(delays[failures++])
      if (pending !== job) failures = 0
    }
    running = false
    opts.onSettled?.(ok)
  }

  return {
    push(value) {
      pending = { value }
      wake?.()
      if (!running) void run()
    },
    cancel() {
      pending = null
      wake?.()
    },
    busy: () => pending !== null,
  }
}
