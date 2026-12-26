/**
 * Bluetooth page-turner pedals (AirTurn, PageFlip, Donner, Coolmusic…) pair
 * as KEYBOARDS and send one key per footswitch. Which key depends on the
 * pedal's mode, so we accept every common mapping:
 *   next: → / ↓ / PageDown / Space / media next track
 *   prev: ← / ↑ / PageUp / media previous track
 * Enter is deliberately not "next": some pedals send it, but so does the
 * on-screen keyboard when someone is finishing a note.
 * Volume keys never reach a web page on Android, so a pedal in that mode has
 * to be switched to another one.
 */
export type PedalAction = 'next' | 'prev'

/** The parts of a KeyboardEvent we read (so tests need no browser). */
export interface PedalKey {
  key?: string
  code?: string
  keyCode?: number
  repeat?: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
}

// Current names, plus the older ones some browsers and pedals still use.
const BY_NAME: Record<string, PedalAction> = {
  ArrowRight: 'next', Right: 'next',
  ArrowDown: 'next', Down: 'next',
  PageDown: 'next',
  ' ': 'next', Space: 'next', Spacebar: 'next',
  MediaTrackNext: 'next', MediaNextTrack: 'next',
  ArrowLeft: 'prev', Left: 'prev',
  ArrowUp: 'prev', Up: 'prev',
  PageUp: 'prev',
  MediaTrackPrevious: 'prev', MediaPreviousTrack: 'prev',
}

// Only consulted when the browser could not name the key.
const BY_KEYCODE: Record<number, PedalAction> = {
  39: 'next', 40: 'next', 34: 'next', 32: 'next', 176: 'next',
  37: 'prev', 38: 'prev', 33: 'prev', 177: 'prev',
}

const isNamed = (key: string | undefined): key is string => !!key && key !== 'Unidentified'

export function pedalAction(e: PedalKey): PedalAction | null {
  if (e.altKey || e.ctrlKey || e.metaKey) return null // browser shortcuts, e.g. Alt+← = back
  if (isNamed(e.key)) return BY_NAME[e.key] ?? null
  if (e.code && BY_NAME[e.code]) return BY_NAME[e.code]
  return (e.keyCode && BY_KEYCODE[e.keyCode]) || null
}

/** What the Stage View readout prints: "ArrowRight", "Space", "code 176". */
export function pedalKeyLabel(e: PedalKey): string {
  if (e.key === ' ') return 'Space'
  if (isNamed(e.key)) return e.key
  if (e.code) return e.code
  return e.keyCode ? `code ${e.keyCode}` : 'unknown'
}

/** Still held down: some pedals re-send the key without marking it a repeat. */
const HELD_MS = 700
/** Released and sent again this fast is the pedal stuttering, not a second tap. */
const BOUNCE_MS = 250

/**
 * One press per tap. Feed it every keydown/keyup; `press` returns the action
 * only for the first signal of a tap. The two directions are independent, so
 * correcting an overshoot (next, then straight back) is never swallowed.
 */
export function createPedalGate() {
  const last: Record<PedalAction, { at: number; held: boolean }> = {
    next: { at: -Infinity, held: false },
    prev: { at: -Infinity, held: false },
  }
  return {
    press(e: PedalKey, now: number): PedalAction | null {
      const action = pedalAction(e)
      if (!action) return null
      const s = last[action]
      const echo = e.repeat === true || now - s.at < (s.held ? HELD_MS : BOUNCE_MS)
      s.at = now // slides, so a long train of repeats still counts once
      s.held = true
      return echo ? null : action
    },
    release(e: PedalKey) {
      const action = pedalAction(e)
      if (action) last[action].held = false
    },
  }
}
