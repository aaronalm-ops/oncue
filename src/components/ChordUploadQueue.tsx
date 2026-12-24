'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { displayTitle, matchTitle, normTitle, suggestSongs } from '@/lib/chords/match-title'

export interface PendingUpload {
  id: string
  original_filename: string
  status: 'parsed' | 'scan' | 'failed'
  draft_title: string | null
  draft_artist: string | null
  draft_key: string | null
  draft_bpm: number | null
  section_count: number
  warnings: string[]
}

export interface MatchSuggestion { id: string; title: string; artist: string | null; created_at?: string }

interface CardState {
  upload: PendingUpload
  suggestions: MatchSuggestion[]
  title: string
  artist: string
  key: string
  bpm: string
  matchId: string | null // null = create new song
  forAttach: boolean // the PDF picked for the service song we came from
  matchTouched: boolean // user picked "Adds to" manually — stop auto-selecting
  busy: boolean
  error: string | null
}

interface Props {
  initialUploads: PendingUpload[]
  librarySongs: MatchSuggestion[]
}

function toCard(u: PendingUpload, target: Target, forAttach = false): CardState {
  return {
    upload: u,
    suggestions: target.suggestions,
    title: u.draft_title ?? '',
    artist: u.draft_artist ?? '',
    key: u.draft_key ?? '',
    bpm: u.draft_bpm != null ? String(u.draft_bpm) : '',
    matchId: target.matchId,
    forAttach,
    matchTouched: false,
    busy: false,
    error: null,
  }
}

interface Target { matchId: string | null; suggestions: MatchSuggestion[] }

export interface AttachIntent {
  songId: string // the service song to link once chords are confirmed
  serviceId: string
  title: string // the chart's title for that song (display + prefill hint)
  linkedId: string | null // library song it is already linked to
}

export default function ChordUploadQueue({ initialUploads, librarySongs, attachIntent = null, onConfirmed }: Props & {
  attachIntent?: AttachIntent | null
  /** Fires when an upload lands in the library — lets the song list update instantly */
  onConfirmed?: (
    result: { library_song_id: string; version_id: string | null },
    meta: { title: string; artist: string | null; key: string | null; label: string },
  ) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  // Oldest first: when a title is in the library twice, the oldest stands for it.
  const oldestFirst = [...librarySongs].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
  const attachTarget = attachIntent
    ? librarySongs.find(s => s.id === attachIntent.linkedId) ?? matchTitle(attachIntent.title, oldestFirst)?.song ?? null
    : null

  /** Which library song a PDF should add to. The PDF's own title decides; the
   *  service song we came from is the fallback. Loose look-alikes are only
   *  pre-selected outside "add chords", where a wrong pick would also link the
   *  service to the wrong song. */
  function targetFor(title: string, forAttach: boolean, fresh?: { match: MatchSuggestion | null; suggestions: MatchSuggestion[] }): Target {
    const { match, suggestions } = fresh ?? suggestSongs(title, oldestFirst)
    let pick = match
    if (forAttach && attachTarget && (!match || normTitle(match.title) === normTitle(attachTarget.title))) pick = attachTarget
    if (!pick && !attachIntent) pick = suggestions[0] ?? null
    return {
      matchId: pick?.id ?? null,
      suggestions: pick ? [pick, ...suggestions.filter(s => s.id !== pick.id)] : suggestions,
    }
  }

  const [cards, setCards] = useState<CardState[]>(
    () => initialUploads.map(u => toCard(u, targetFor(u.draft_title ?? '', false)))
  )
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null)
  const [uploadErrors, setUploadErrors] = useState<string[]>([])
  const [notices, setNotices] = useState<string[]>([]) // neutral info (not errors)
  const router = useRouter()
  const attachDoneRef = useRef(false)
  const pickerOpenedRef = useRef(false)

  // Arrived via a service song's "add chords" — open the file picker right away
  useEffect(() => {
    if (attachIntent && !pickerOpenedRef.current) {
      pickerOpenedRef.current = true
      inputRef.current?.click()
    }
  }, [attachIntent])

  const [pasteBusy, setPasteBusy] = useState(false)

  /** No PDF? Paste-first path: create/match the library song, start an empty
   *  version, link it to the service song, and go straight to the editor. */
  async function pasteInstead() {
    if (!attachIntent || attachDoneRef.current || pasteBusy) return
    setPasteBusy(true)
    try {
      const { createClient: createBrowserClient } = await import('@/lib/supabase/client')
      const supabase = createBrowserClient()
      let libId = attachIntent.linkedId
      if (!libId) {
        const { data: libs, error: libErr } = await supabase
          .from('library_songs').select('id, title').order('created_at', { ascending: true })
        // Can't see the library? Stop here rather than add a song it may already have.
        if (libErr) { console.error('library lookup failed', libErr.message); return }
        libId = matchTitle(attachIntent.title, libs ?? [])?.song.id ?? null
      }
      if (!libId) {
        const { data: created, error } = await supabase
          .from('library_songs').insert({ title: displayTitle(attachIntent.title) }).select('id').single()
        if (error || !created) { console.error('create song failed', error?.message); return }
        libId = created.id
      }
      const { data: ver, error: vErr } = await supabase
        .from('song_versions')
        .insert({ library_song_id: libId, label: 'Pasted', content_chordpro: '' })
        .select('id')
        .single()
      if (vErr || !ver) { console.error('create version failed', vErr?.message); return }
      attachDoneRef.current = true
      await supabase.from('song_links').upsert(
        { song_id: attachIntent.songId, library_song_id: libId },
        { onConflict: 'song_id', ignoreDuplicates: false },
      )
      router.push(`/library/${libId}/version/${ver.id}?returnTo=/services/${attachIntent.serviceId}`)
    } finally {
      setPasteBusy(false)
    }
  }

  function patchCard(id: string, patch: Partial<CardState>) {
    setCards(prev => prev.map(c => (c.upload.id === id ? { ...c, ...patch } : c)))
  }

  /** Title edits re-run the duplicate matcher live; the auto-pick follows
   *  along unless the user chose an "Adds to" target themselves. */
  function changeTitle(id: string, title: string) {
    setCards(prev => prev.map(c => {
      if (c.upload.id !== id) return c
      const target = targetFor(title, c.forAttach)
      return {
        ...c,
        title,
        suggestions: target.suggestions,
        matchId: c.matchTouched ? c.matchId : target.matchId,
      }
    }))
  }

  async function handleFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    if (files.length === 0) return
    setUploadErrors([])
    const errs: string[] = []

    // Lazy-load the browser PDF extractor once per batch
    const { extractPdfInBrowser } = await import('@/lib/chords/extract-client')

    for (let i = 0; i < files.length; i++) {
      setProgress({ current: i + 1, total: files.length })
      const formData = new FormData()
      formData.append('file', files[i])
      try {
        // Extract text in the browser — fonts always resolve here, unlike serverless
        try {
          const extracted = await extractPdfInBrowser(files[i])
          formData.append('lines', JSON.stringify(extracted.lines))
          formData.append('has_text_layer', String(extracted.hasTextLayer))
        } catch {
          formData.append('lines', '')
          formData.append('has_text_layer', 'false')
        }
        const res = await fetch('/api/library/uploads', { method: 'POST', body: formData })
        const data = await res.json()
        if (!res.ok) {
          errs.push(`${files[i].name}: ${data.error ?? 'Upload failed'}`)
        } else {
          const u = data.upload as PendingUpload
          const forAttach = !!attachIntent && files.length === 1
          const target = targetFor(u.draft_title ?? '', forAttach, { match: data.match ?? null, suggestions: data.suggestions ?? [] })
          setCards(prev => [...prev, toCard(u, target, forAttach)])
        }
      } catch {
        errs.push(`${files[i].name}: network error`)
      }
    }

    setProgress(null)
    if (inputRef.current) inputRef.current.value = ''
    if (errs.length) setUploadErrors(errs)
  }

  async function confirm(card: CardState) {
    if (!card.title.trim()) {
      patchCard(card.upload.id, { error: 'Title is required' })
      return
    }
    patchCard(card.upload.id, { busy: true, error: null })
    const res = await fetch(`/api/library/uploads/${card.upload.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: card.title.trim(),
        artist: card.artist.trim() || null,
        key: card.key.trim() || null,
        bpm: card.bpm.trim() ? parseInt(card.bpm, 10) : null,
        library_song_id: card.matchId,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      if (res.status === 404) {
        // Another member beat us to it — clear the card, no scary red error
        setCards(prev => prev.filter(c => c.upload.id !== card.upload.id))
        setNotices(prev => [...prev, `"${card.title.trim() || card.upload.original_filename}" was already handled by another member`])
        return
      }
      patchCard(card.upload.id, { busy: false, error: data.error ?? 'Failed' })
      return
    }
    setCards(prev => prev.filter(c => c.upload.id !== card.upload.id))

    // Tell the library list right away — the song appears without any reload
    if (data.library_song_id) {
      onConfirmed?.(
        { library_song_id: data.library_song_id, version_id: data.version_id ?? null },
        {
          title: card.title.trim(),
          artist: card.artist.trim() || null,
          key: card.key.trim() || null,
          label: card.upload.original_filename,
        },
      )
    }

    // Came here from a service song's "add chords"? Link that song to the
    // confirmed library entry, then jump straight to review & approve.
    if (attachIntent && !attachDoneRef.current && data.library_song_id) {
      attachDoneRef.current = true
      const { createClient: createBrowserClient } = await import('@/lib/supabase/client')
      const supabase = createBrowserClient()
      const { error: linkErr } = await supabase
        .from('song_links')
        .upsert(
          { song_id: attachIntent.songId, library_song_id: data.library_song_id },
          { onConflict: 'song_id', ignoreDuplicates: false },
        )
      if (linkErr) console.error('service-song link failed', linkErr.message)
      if (data.version_id) {
        // Approve in the editor returns to the service this came from
        router.push(`/library/${data.library_song_id}/version/${data.version_id}?returnTo=/services/${attachIntent.serviceId}`)
        return
      }
    }

    // A scan has no extracted text — the ONLY next step is pasting chords, so
    // take the user straight to the editor instead of leaving them to hunt.
    if (card.upload.status === 'scan' && data.library_song_id && data.version_id) {
      router.push(`/library/${data.library_song_id}/version/${data.version_id}`)
      return
    }
    // P3: no refresh — onConfirmed already updated the list optimistically
  }

  async function discard(card: CardState) {
    patchCard(card.upload.id, { busy: true, error: null })
    const res = await fetch(`/api/library/uploads/${card.upload.id}`, { method: 'DELETE' })
    if (res.ok || res.status === 404) {
      // 404 = someone else already confirmed/discarded it — same outcome
      setCards(prev => prev.filter(c => c.upload.id !== card.upload.id))
    } else {
      const data = await res.json()
      patchCard(card.upload.id, { busy: false, error: data.error ?? 'Failed to discard' })
    }
  }

  async function confirmAllClean() {
    for (const card of cards.filter(c => c.upload.status === 'parsed' && !c.busy)) {
      await confirm(card)
    }
  }

  const cleanCount = cards.filter(c => c.upload.status === 'parsed').length
  const uploading = progress !== null

  return (
    <div className="mb-6">
      {attachIntent && (
        <div className="mb-3 rounded-xl border border-purple-800/60 bg-purple-950/40 px-3 py-2.5 flex items-center gap-2">
          <p className="flex-1 min-w-0 text-xs text-purple-200">
            Adding chords for <span className="font-semibold">&ldquo;{attachIntent.title}&rdquo;</span> —
            upload its PDF, confirm, then approve. It links back to the service automatically.
          </p>
          <button
            onClick={pasteInstead}
            disabled={pasteBusy}
            className="shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold bg-purple-600 text-white disabled:opacity-50"
          >
            {pasteBusy ? 'Opening…' : 'Paste chords instead'}
          </button>
          <button
            onClick={() => router.replace('/library')}
            className="shrink-0 text-[11px] text-purple-300 underline underline-offset-2"
          >
            Cancel
          </button>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={handleFiles}
      />
      <div className="flex items-center gap-2">
        <button
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 border border-purple-800/60 text-purple-300 text-sm font-semibold disabled:opacity-50 active:scale-95 transition-transform"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16V4m0 0L3 8m4-4l4 4m5 12V8m0 0l-4 4m4-4l4 4" />
          </svg>
          {uploading ? `Reading ${progress!.current} / ${progress!.total}…` : 'Upload chord PDFs'}
        </button>
        {cards.length > 1 && cleanCount > 1 && !uploading && (
          <button onClick={confirmAllClean}
            className="px-3 py-1.5 rounded-xl bg-purple-600 text-white text-sm font-semibold active:scale-95 transition-transform">
            Add all to library ({cleanCount})
          </button>
        )}
      </div>

      {uploadErrors.length > 0 && (
        <div className="mt-2 space-y-0.5">
          {uploadErrors.map((err, i) => <p key={i} className="text-red-400 text-xs">{err}</p>)}
        </div>
      )}
      {notices.length > 0 && (
        <div className="mt-2 space-y-0.5">
          {notices.map((n, i) => <p key={i} className="text-zinc-400 text-xs">{n}</p>)}
        </div>
      )}

      {cards.length > 0 && (
        <div className="mt-4 space-y-3">
          <p className="text-xs text-zinc-500 font-medium">
            {cards.length} upload{cards.length === 1 ? '' : 's'} ready — check the details below, then add to the library
          </p>
          {cards.map(card => (
            <div key={card.upload.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <p className="text-xs text-zinc-500 truncate flex-1">{card.upload.original_filename}</p>
                <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  card.upload.status === 'parsed'
                    ? 'bg-green-900/40 text-green-400'
                    : card.upload.status === 'scan'
                      ? 'bg-amber-900/40 text-amber-400'
                      : 'bg-red-900/40 text-red-400'
                }`}>
                  {card.upload.status === 'parsed'
                    ? `Parsed — ${card.upload.section_count} section${card.upload.section_count === 1 ? '' : 's'}`
                    : card.upload.status === 'scan' ? 'Scan — needs paste' : 'Extraction failed'}
                </span>
              </div>

              {card.upload.warnings.length > 0 && (
                <p className="text-[11px] text-amber-500/90">{card.upload.warnings.join(' · ')}</p>
              )}

              <div className="grid grid-cols-2 gap-2">
                <input value={card.title} onChange={e => changeTitle(card.upload.id, e.target.value)}
                  placeholder="Title *"
                  className="col-span-2 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-purple-600" />
                <input value={card.artist} onChange={e => patchCard(card.upload.id, { artist: e.target.value })}
                  placeholder="Artist"
                  className="col-span-2 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-purple-600" />
                <input value={card.key} onChange={e => patchCard(card.upload.id, { key: e.target.value })}
                  placeholder="Key (e.g. G)"
                  className="bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-purple-600" />
                <input value={card.bpm} onChange={e => patchCard(card.upload.id, { bpm: e.target.value.replace(/\D/g, '') })}
                  placeholder="BPM" inputMode="numeric"
                  className="bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-purple-600" />
              </div>

              <div>
                <label className="text-[10px] font-semibold uppercase tracking-widest text-zinc-500">Adds to</label>
                <select
                  value={card.matchId ?? ''}
                  onChange={e => patchCard(card.upload.id, { matchId: e.target.value || null, matchTouched: true })}
                  className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-purple-600"
                >
                  <option value="">New song: “{card.title || 'Untitled'}”</option>
                  {(() => {
                    const opts = card.suggestions.length ? [...card.suggestions] : [...librarySongs]
                    // Keep a manually chosen target visible even if fresh
                    // suggestions no longer include it
                    if (card.matchId && !opts.some(o => o.id === card.matchId)) {
                      const sel = librarySongs.find(s => s.id === card.matchId)
                      if (sel) opts.unshift(sel)
                    }
                    return opts.map(s => (
                      <option key={s.id} value={s.id}>
                        Existing: {s.title}{s.artist ? ` — ${s.artist}` : ''}
                      </option>
                    ))
                  })()}
                </select>
                {card.suggestions.length > 0 && card.matchId === card.suggestions[0].id && (
                  <p className="mt-1 text-[11px] text-purple-400">Matched an existing song — will be added as a new version</p>
                )}
              </div>

              {card.error && <p className="text-xs text-red-400">{card.error}</p>}

              <div className="flex gap-2">
                <button onClick={() => discard(card)} disabled={card.busy}
                  className="px-3 py-2 rounded-xl bg-zinc-800 text-zinc-400 text-sm disabled:opacity-50">
                  Discard
                </button>
                <button onClick={() => confirm(card)} disabled={card.busy}
                  className="flex-1 py-2 rounded-xl bg-purple-600 text-white text-sm font-semibold disabled:opacity-50 active:scale-95 transition-transform">
                  {card.busy ? 'Saving…' : card.upload.status === 'scan' ? 'Add & paste chords' : 'Add to library'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
