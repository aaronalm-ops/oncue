'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import Avatar from '@/components/Avatar'
import { InstinctIcon } from '@/components/InstinctIcon'
import { CHART_TAG, type UnseenChart } from '@/lib/chart-views'
import { refreshUnseenCharts, useUnseenCharts } from '@/lib/use-unseen-charts'
import { groupServices, heroLabel } from '@/lib/service-groups'

interface Service {
  id: string
  service_date: string
  day_of_week: string
}

function formatDate(dateStr: string) {
  const date = new Date(dateStr + 'T00:00:00')
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

function whatsappUrl(service: Service) {
  // W7: neutral wording (works for chart uploads AND setlist drafts) + a
  // direct link so the team lands on the service in one tap.
  const label = formatDate(service.service_date)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const text = `The service for ${label} is up on OnCue: ${origin}/services/${service.id}`
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

function ShareLink({ service, className }: { service: Service; className: string }) {
  return (
    <a href={whatsappUrl(service)} target="_blank" rel="noopener noreferrer"
      className={`shrink-0 transition-colors ${className}`} aria-label="Share on WhatsApp"
      suppressHydrationWarning /* the link needs the site address, known only in the browser */>
      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
      </svg>
    </a>
  )
}

export default function ServicesClient({
  services,
  isPrivileged,
  canCreateSetlist,
  todayStr,
  leaders = {},
  songCounts = {},
  initialUnseen = [],
}: {
  services: Service[]
  isPrivileged: boolean
  canCreateSetlist: boolean
  todayStr: string
  leaders?: Record<string, { name: string | null }>
  songCounts?: Record<string, number>
  initialUnseen?: UnseenChart[]
}) {
  const [query, setQuery] = useState('')
  const { hero, upcoming, past } = groupServices(services, todayStr)
  const [showPast, setShowPast] = useState(hero === null) // nothing ahead: don't open on a blank page

  // Ask again whenever the list is shown or reloaded. Going "back" here shows
  // the page as it was, before the chart was opened.
  const unseen = useUnseenCharts(initialUnseen)
  useEffect(() => { void refreshUnseenCharts() }, [services])
  const tagFor = (id: string) => {
    const u = unseen.find(c => c.service_id === id)
    return u ? CHART_TAG[u.status] : null
  }
  const ledBy = (id: string) => (leaders[id] ? `Led by ${leaders[id].name ?? 'worship leader'}` : null)

  const q = query.trim().toLowerCase()
  const results = q
    ? services.filter(s => `${formatDate(s.service_date)} ${leaders[s.id]?.name ?? ''}`.toLowerCase().includes(q))
    : []

  const row = (s: Service) => {
    const tag = tagFor(s.id)
    return (
      <div key={s.id} className="flex items-center bg-surface rounded-xl overflow-hidden">
        <Link href={`/services/${s.id}`} className="flex-1 px-4 py-4 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="font-semibold text-white leading-tight">{formatDate(s.service_date)}</p>
            {tag && <span className="shrink-0 rounded-lg bg-accent px-2 py-0.5 text-[11px] font-bold text-white">{tag}</span>}
          </div>
          <div className="flex items-center gap-1.5 mt-1">
            {leaders[s.id] && <Avatar name={leaders[s.id].name} size={18} />}
            <span className="text-xs text-zinc-500 truncate">{ledBy(s.id) ?? 'No worship leader yet'}</span>
          </div>
        </Link>
        <ShareLink service={s} className="px-4 py-4 text-zinc-600 hover:text-green-400" />
      </div>
    )
  }

  if (services.length === 0) {
    return (
      <div className="text-zinc-500 text-center py-16">
        <p>No services yet.</p>
        {isPrivileged && <p className="text-sm mt-1">Upload a chart to get started.</p>}
        {canCreateSetlist && (
          <Link href="/services/new"
            className="inline-flex items-center gap-2 mt-4 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white active:scale-95 transition-transform">
            <InstinctIcon name="create" size={16} /> New setlist
          </Link>
        )}
      </div>
    )
  }

  const heroTag = hero && tagFor(hero.id)
  const heroSongs = hero ? songCounts[hero.id] ?? 0 : 0

  return (
    <div className="space-y-6">
      {/* Search */}
      <div className="relative">
        <InstinctIcon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input
          type="text" value={query} onChange={e => setQuery(e.target.value)}
          placeholder="Search by date or leader"
          aria-label="Search services"
          className="w-full bg-surface border border-zinc-800 rounded-xl pl-9 pr-10 py-2.5 text-white placeholder:text-zinc-600 focus:outline-none focus:border-accent text-sm"
        />
        {query && (
          <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {q ? (
        <div className="space-y-3">
          {results.map(row)}
          {results.length === 0 && (
            <p className="text-zinc-500 text-sm text-center py-8">No results for &ldquo;{query}&rdquo;</p>
          )}
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-zinc-400">Upcoming</h2>
            {hero ? (
              <div className="relative rounded-2xl bg-gradient-to-br from-purple-600 to-purple-950">
                <Link href={`/services/${hero.id}`} className="block rounded-2xl px-5 py-6 pr-14 active:opacity-90 transition-opacity">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-purple-200">{heroLabel(hero.service_date, todayStr)}</span>
                    {heroTag && <span className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-purple-700">{heroTag}</span>}
                  </div>
                  <p className="mt-1 text-2xl font-bold leading-tight text-white">{formatDate(hero.service_date)}</p>
                  <p className="mt-2 text-sm text-purple-200">
                    {[ledBy(hero.id) ?? 'No worship leader yet', heroSongs > 0 && `${heroSongs} ${heroSongs === 1 ? 'song' : 'songs'}`].filter(Boolean).join(' · ')}
                  </p>
                </Link>
                <ShareLink service={hero} className="absolute right-2 top-3 p-3 text-purple-200 hover:text-white" />
              </div>
            ) : (
              <p className="text-sm text-zinc-500">Nothing coming up yet.</p>
            )}
            {upcoming.map(row)}

            {canCreateSetlist && (
              <Link href="/services/new"
                className="flex items-center gap-3 rounded-xl border border-zinc-800 px-4 py-3.5 text-sm font-semibold text-white active:bg-surface transition-colors">
                <InstinctIcon name="create" size={18} className="text-purple-400" />
                New setlist
              </Link>
            )}
          </section>

          {past.length > 0 && (
            <section className="space-y-3">
              <button onClick={() => setShowPast(o => !o)} aria-expanded={showPast}
                className="flex w-full items-center gap-2 py-1 text-sm font-semibold text-zinc-400">
                Past ({past.length})
                <svg className={`w-3.5 h-3.5 transition-transform ${showPast ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </button>
              {showPast && past.map(row)}
            </section>
          )}
        </>
      )}
    </div>
  )
}
