import type { createClient } from '@/lib/supabase/client'
import { createLatestSaver } from '@/lib/latest-saver'
import type { LivePosition } from '@/lib/live-position'

/** A save that hangs on bad wifi must not hold up the presses behind it. */
const SAVE_TIMEOUT_MS = 5000

/** The queue Live and Stage View (Go Live) broadcast their moves through. */
export function createPositionSaver(
  getClient: () => ReturnType<typeof createClient>,
  serviceId: string,
  userId: string,
  onSettled: (ok: boolean) => void,
) {
  return createLatestSaver<LivePosition>(async ({ song, section }) => {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), SAVE_TIMEOUT_MS)
    try {
      const { error } = await getClient().from('session_state').upsert({
        service_id: serviceId,
        current_song_index: song,
        current_section_index: section,
        updated_at: new Date().toISOString(),
        updated_by: userId,
      }, { onConflict: 'service_id' }).abortSignal(abort.signal)
      if (error) console.error('[live] saving the position failed', error)
      return !error
    } finally {
      clearTimeout(timer)
    }
  }, { onSettled })
}
