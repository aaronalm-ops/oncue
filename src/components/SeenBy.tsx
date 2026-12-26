'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import Avatar from '@/components/Avatar'
import { VIEW_RECORDED } from '@/components/RecordView'

interface Person { user_id: string; display_name: string | null; status: 'seen' | 'earlier' | 'not_opened' }

/** "Seen by 9 of 14" for leaders and admins; tap for names. The database
 *  returns nothing to members, and nothing at all before v23 is run. */
export default function SeenBy({ serviceId }: { serviceId: string }) {
  const [people, setPeople] = useState<Person[]>([])
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let gone = false
    const load = async () => {
      const { data, error } = await createClient().rpc('service_seen_by', { p_service_id: serviceId })
      if (!gone && !error) setPeople((data ?? []) as Person[])
    }
    void load()
    window.addEventListener(VIEW_RECORDED, load)
    return () => { gone = true; window.removeEventListener(VIEW_RECORDED, load) }
  }, [serviceId])

  if (people.length === 0) return null
  const seen = people.filter(p => p.status === 'seen')
  const notYet = people.filter(p => p.status !== 'seen')

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="mt-3 flex items-center gap-2 rounded-xl bg-surface border border-zinc-800 px-3 py-2 text-sm text-zinc-300 active:bg-raised transition-colors"
      >
        Seen by {seen.length} of {people.length}
        <svg className="w-3.5 h-3.5 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/60" onClick={() => setOpen(false)} />
          <div role="dialog" aria-label="Seen by"
            className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-zinc-700 bg-surface p-4 pb-8">
            <div className="max-w-lg mx-auto">
              <div className="max-h-[60vh] overflow-y-auto space-y-5">
                <Group title={`Not opened yet (${notYet.length})`} people={notYet} />
                <Group title={`Opened (${seen.length})`} people={seen} />
              </div>
              <button onClick={() => setOpen(false)}
                className="mt-4 w-full rounded-xl bg-raised py-3 text-sm font-semibold text-white">
                Done
              </button>
            </div>
          </div>
        </>
      )}
    </>
  )
}

function Group({ title, people }: { title: string; people: Person[] }) {
  if (people.length === 0) return null
  return (
    <div>
      <p className="text-xs font-semibold text-zinc-500 mb-2">{title}</p>
      <ul className="space-y-2">
        {people.map(p => (
          <li key={p.user_id} className="flex items-center gap-3">
            <Avatar name={p.display_name} size={28} />
            <span className="min-w-0 flex-1 truncate text-sm text-white">{p.display_name || 'Unnamed member'}</span>
            {p.status === 'earlier' && <span className="shrink-0 text-xs text-zinc-500">saw an earlier version</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
