'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

const scrollToMe = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' })

/** Admins and master only (the database enforces the same rule). */
export default function DeleteService({ serviceId, filename }: { serviceId: string; filename: string }) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleDelete() {
    setDeleting(true)
    setError(null)
    const supabase = createClient()
    // .select() because a delete the database refuses is not an error, it
    // just removes nothing.
    const { data, error: err } = await supabase.from('services').delete().eq('id', serviceId).select('id')
    if (err || !data?.length) {
      setDeleting(false)
      setError(`Couldn't delete this service${err ? `: ${err.message}` : ''}. Try again.`)
      return
    }
    // Best effort: a leftover file is harmless.
    supabase.storage.from('charts').remove([`${serviceId}/${filename}`]).catch(() => {})
    router.replace('/services')
    router.refresh() // the tab bar may still point at the deleted service
  }

  if (!confirming) {
    return (
      <button onClick={() => setConfirming(true)}
        className="text-sm text-red-400 py-2 active:text-red-300 transition-colors">
        Delete service
      </button>
    )
  }

  return (
    // Opens at the very bottom of the page: bring it clear of the tab bar.
    <div ref={scrollToMe} className="rounded-2xl bg-surface border border-red-900 p-4">
      <p className="text-sm text-white">Delete this service for everyone? This can&rsquo;t be undone.</p>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button onClick={() => { setConfirming(false); setError(null) }} disabled={deleting}
          className="flex-1 rounded-xl bg-raised py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          Cancel
        </button>
        <button onClick={handleDelete} disabled={deleting}
          className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          {deleting ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </div>
  )
}
