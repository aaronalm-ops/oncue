'use client'

import { useEffect, useRef } from 'react'
import { createPedalGate, pedalAction, pedalKeyLabel, type PedalAction, type PedalKey } from '@/lib/pedal'

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

/**
 * Listens for a page-turner pedal while the view is open. Shared by Stage View
 * and Live so both count presses the same way.
 *
 * Media keys reach a page in one of two ways: as a normal keydown, or (once
 * audio is playing) through the Media Session. Both go through one gate, so a
 * tap that arrives twice still counts once.
 */
export function usePedal(onPress: (action: PedalAction) => void, onKey?: (label: string) => void) {
  // Latest handlers in refs, so the listener is registered once.
  const pressRef = useRef(onPress)
  const keyRef = useRef(onKey)
  useEffect(() => { pressRef.current = onPress; keyRef.current = onKey })

  useEffect(() => {
    const gate = createPedalGate()

    function onDown(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null
      if (el && (TYPING.has(el.tagName) || el.isContentEditable)) return
      keyRef.current?.(pedalKeyLabel(e))
      if (!pedalAction(e)) return
      e.preventDefault() // repeats too, or a held pedal scrolls the page
      const action = gate.press(e, performance.now())
      if (action) pressRef.current(action)
    }
    const onUp = (e: KeyboardEvent) => gate.release(e)

    function media(key: PedalKey) {
      keyRef.current?.(pedalKeyLabel(key))
      const action = gate.press(key, performance.now())
      gate.release(key) // the Media Session has no "key up"
      if (action) pressRef.current(action)
    }
    const session = 'mediaSession' in navigator ? navigator.mediaSession : null
    const setMedia = (name: MediaSessionAction, handler: (() => void) | null) => {
      try { session?.setActionHandler(name, handler) } catch { /* not supported here */ }
    }

    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    setMedia('nexttrack', () => media({ key: 'MediaTrackNext' }))
    setMedia('previoustrack', () => media({ key: 'MediaTrackPrevious' }))
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      setMedia('nexttrack', null)
      setMedia('previoustrack', null)
    }
  }, [])
}
