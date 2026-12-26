'use client'

import { useSyncExternalStore } from 'react'
import { createClient } from '@/lib/supabase/client'
import { fetchUnseenCharts, type UnseenChart } from '@/lib/chart-views'

// Shared by the Home list (tags) and the tab bar (dot). The tab bar lives in
// the root layout, which doesn't re-render as you move around the app, so
// opening a chart has to clear its dot from here.
let current: UnseenChart[] | null = null
const listeners = new Set<() => void>()

export async function refreshUnseenCharts() {
  const next = await fetchUnseenCharts(createClient()).catch(() => null)
  if (!next) return
  current = next
  listeners.forEach(l => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useUnseenCharts(initial: UnseenChart[]): UnseenChart[] {
  return useSyncExternalStore(subscribe, () => current, () => null) ?? initial
}
