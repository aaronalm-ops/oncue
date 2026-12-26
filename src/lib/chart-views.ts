import type { SupabaseClient } from '@supabase/supabase-js'

/** One of the viewer's unopened charts (my_unseen_charts, v23). */
export interface UnseenChart { service_id: string; service_date: string; status: 'new' | 'updated' }

export const CHART_TAG: Record<UnseenChart['status'], string> = {
  new: 'New chart',
  updated: 'Chart updated',
}

/** Empty before v23 has been run, when signed out, or offline. */
export async function fetchUnseenCharts(supabase: SupabaseClient): Promise<UnseenChart[] | null> {
  const { data, error } = await supabase.rpc('my_unseen_charts')
  return error ? null : ((data ?? []) as UnseenChart[])
}

/** Which chart upload a page is showing. Null while it is still a setlist draft. */
export async function fetchChartVersion(supabase: SupabaseClient, serviceId: string): Promise<string | null> {
  const { data } = await supabase
    .from('services').select('uploaded_at, source_filename').eq('id', serviceId).maybeSingle()
  const s = data as { uploaded_at: string | null; source_filename: string } | null
  return s && s.source_filename !== 'setlist-draft' ? s.uploaded_at : null
}

/** Where the Home tab goes: today's service, unless the only unopened charts
 *  are for other days. Then the list, or the dot would lead nowhere. */
export function homeHrefFor(todayId: string | null, unseen: UnseenChart[]): string {
  if (!todayId) return '/services'
  if (unseen.length > 0 && !unseen.some(u => u.service_id === todayId)) return '/services'
  return `/services/${todayId}`
}
