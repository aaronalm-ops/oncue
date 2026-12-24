'use client'

import { useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { refreshUnseenCharts } from '@/lib/use-unseen-charts'

/** Fired once our own view is stored, so "Seen by" can count it. */
export const VIEW_RECORDED = 'oncue:view-recorded'

/** Marks this chart version as opened. Runs in the browser rather than on the
 *  server because a slow phone may be shown a saved copy of the page. */
export default function RecordView({ serviceId, version }: { serviceId: string; version: string | null }) {
  useEffect(() => {
    if (!version) return
    createClient().rpc('record_service_view', { p_service_id: serviceId, p_version: version }).then(({ error }) => {
      if (error) return // v23 not run yet, or offline: it records next time
      window.dispatchEvent(new Event(VIEW_RECORDED))
      void refreshUnseenCharts()
    })
  }, [serviceId, version])
  return null
}
