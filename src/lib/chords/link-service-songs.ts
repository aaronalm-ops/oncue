import type { createClient } from '@/lib/supabase/server'
import { linkClashes, matchTitle } from '@/lib/chords/match-title'

type Supabase = Awaited<ReturnType<typeof createClient>>
export interface MadeMatch { chart: string; library: string }

async function loadTitles(supabase: Supabase, serviceId: string) {
  const [songsRes, libRes] = await Promise.all([
    supabase.from('songs').select('id, title').eq('service_id', serviceId).eq('in_chart', true).order('order_index'),
    supabase.from('library_songs').select('id, title').order('created_at', { ascending: true }),
  ])
  if (songsRes.error) throw new Error(songsRes.error.message)
  if (libRes.error) throw new Error(libRes.error.message)
  const songs = songsRes.data ?? []
  const linksRes = await supabase.from('song_links').select('song_id, library_song_id').in('song_id', songs.map(s => s.id))
  if (linksRes.error) throw new Error(linksRes.error.message)
  return { songs, library: libRes.data ?? [], links: new Map((linksRes.data ?? []).map(l => [l.song_id, l.library_song_id])) }
}

/** A corrected chart re-uses the old song rows, links included. Drop a link
 *  that now points at a look-alike: Psalm 23's chords on Psalm 24. */
export async function dropClashingLinks(supabase: Supabase, serviceId: string): Promise<void> {
  const { songs, library, links } = await loadTitles(supabase, serviceId)
  const titleById = new Map(library.map(l => [l.id, l.title]))
  const stale = songs.filter(s => {
    const linked = titleById.get(links.get(s.id) ?? '')
    return linked !== undefined && linkClashes(s.title, linked)
  })
  if (stale.length === 0) return
  const { error } = await supabase.from('song_links').delete().in('song_id', stale.map(s => s.id))
  if (error) throw new Error(error.message)
}

/** Link chart songs whose title differs slightly from the library's. Exact
 *  titles resolve without a link, and an existing link is never replaced. */
export async function linkServiceSongs(supabase: Supabase, serviceId: string): Promise<MadeMatch[]> {
  const { songs, library, links } = await loadTitles(supabase, serviceId)
  const found = songs.flatMap(s => {
    const m = links.has(s.id) ? null : matchTitle(s.title, library)
    return m && m.rule !== 'exact' ? [{ song: s, lib: m.song }] : []
  })
  if (found.length === 0) return []
  const { error } = await supabase
    .from('song_links')
    .upsert(found.map(f => ({ song_id: f.song.id, library_song_id: f.lib.id })), { onConflict: 'song_id', ignoreDuplicates: true })
  if (error) throw new Error(error.message)
  return found.map(f => ({ chart: f.song.title, library: f.lib.title }))
}
