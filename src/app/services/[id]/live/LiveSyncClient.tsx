'use client'

import { useEffect, useState, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { usePedal } from '@/lib/use-pedal'
import { clampPosition, stepSection, stepSong, type LivePosition } from '@/lib/live-position'
import { createPositionSaver } from '@/lib/session-position'
import Link from 'next/link'
import ChordsPane from '@/components/ChordsPane'
import ChordSheetViewer from '@/components/ChordSheetViewer'
import PulsePrompt from '@/components/PulsePrompt'
import PadControl from '@/components/PadControl'
import { usePulsePref } from '@/lib/use-pulse'
import { effectiveSectionKeys } from '@/lib/chords/format'
import type { SongChordsData, SongTempoData } from '@/lib/chords/service-chords'

interface ImpromptuShare {
  librarySongId: string
  title: string
  storedKey: string | null
  body: string
  sharedKey: string | null
}

interface Instruction { id: string; instrument: string; text: string; is_intro: boolean }
interface Section { id: string; order_index: number; label: string; comments: string; key_change?: string | null; instructions: Instruction[] }
interface Song { id: string; order_index: number; title: string; scale: string | null; medley_group: string | null; reference_links: string[]; sections: Section[] }

interface Props {
  serviceId: string
  userId: string
  songs: Song[]
  instruments: string[]
  userInstrument: string | null
  initialSongIndex: number
  initialSectionIndex: number
  chordsBySongId: Record<string, SongChordsData>
  /** Library identity + tempo for every song, chord sheet or not (v19). */
  tempoBySongId: Record<string, SongTempoData>
  prefsByLibraryId: Record<string, string>
  canMapSections: boolean
  initialImpromptu: ImpromptuShare | null
  preferredKey: string | null // global transpose preference; null = actual
}

export default function LiveSyncClient({ serviceId, userId, songs, instruments, userInstrument, initialSongIndex, initialSectionIndex, chordsBySongId, tempoBySongId, prefsByLibraryId, canMapSections, initialImpromptu, preferredKey }: Props) {
  const [songIdx, setSongIdx] = useState(initialSongIndex)
  const [sectionIdx, setSectionIdx] = useState(initialSectionIndex)
  const [highContrast, setHighContrast] = useState(false)
  const [viewInstrument, setViewInstrument] = useState(userInstrument ?? instruments[0] ?? null)
  const [notesOpen, setNotesOpen] = useState(false)
  const [pressing, setPressing] = useState<'prev' | 'next' | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [syncStatus, setSyncStatus] = useState<'live' | 'reconnecting' | 'offline'>('live')
  const [paneIdx, setPaneIdx] = useState(0) // 0 = chart, 1 = chords (phone swipe)
  const swipeRef = useRef<HTMLDivElement | null>(null)
  const [impromptu, setImpromptu] = useState<ImpromptuShare | null>(initialImpromptu)
  const impromptuRef = useRef<string | null>(initialImpromptu?.librarySongId ?? null)
  const [endingImpromptu, setEndingImpromptu] = useState(false)

  // A library song was pushed live mid-service — fetch its sheet and overlay it
  async function applyImpromptu(libId: string | null, sharedKey: string | null) {
    if (libId === impromptuRef.current) {
      // Same song, corrected key (identify → "the leader moved to A") — the
      // sheet is already here; just re-key it for everyone.
      setImpromptu(cur => (cur && cur.librarySongId === libId && cur.sharedKey !== sharedKey ? { ...cur, sharedKey } : cur))
      return
    }
    impromptuRef.current = libId
    if (libId === null) {
      setImpromptu(null)
      return
    }
    const client = getClient()
    const [{ data: libSong }, { data: versions }] = await Promise.all([
      client.from('library_songs').select('title').eq('id', libId).single(),
      client
        .from('song_versions')
        .select('stored_key, content_chordpro')
        .eq('library_song_id', libId)
        .not('reviewed_at', 'is', null)
        .order('reviewed_at', { ascending: false })
        .limit(1),
    ])
    const v = versions?.[0]
    if (libSong && v?.content_chordpro && impromptuRef.current === libId) {
      setImpromptu({ librarySongId: libId, title: libSong.title, storedKey: v.stored_key, body: v.content_chordpro, sharedKey })
    }
  }

  async function endImpromptu() {
    setEndingImpromptu(true)
    try {
      const { error } = await getClient().rpc('set_impromptu', {
        p_service_id: serviceId,
        p_library_song_id: null,
        p_key: null,
      })
      if (error) console.error('[live] end impromptu failed', error)
    } finally {
      setEndingImpromptu(false)
    }
    impromptuRef.current = null
    setImpromptu(null)
  }

  const hasAnyChords = songs.some(s => chordsBySongId[s.id])

  function onSwipeScroll() {
    const el = swipeRef.current
    if (!el || el.clientWidth === 0) return
    setPaneIdx(Math.round(el.scrollLeft / el.clientWidth))
  }

  function scrollToPane(idx: number) {
    const el = swipeRef.current
    if (!el) return
    el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' })
  }

  // Rolling swipe: at either edge, swiping "past the end" wraps to the other
  // pane — so either direction always switches, no dead ends.
  const touchStartRef = useRef<{ x: number; y: number; left: number } | null>(null)
  function onPaneTouchStart(e: React.TouchEvent) {
    const t = e.touches[0]
    touchStartRef.current = { x: t.clientX, y: t.clientY, left: swipeRef.current?.scrollLeft ?? 0 }
  }
  function onPaneTouchEnd(e: React.TouchEvent) {
    const start = touchStartRef.current
    touchStartRef.current = null
    const el = swipeRef.current
    if (!start || !el) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.2) return
    const max = el.scrollWidth - el.clientWidth
    if (max <= 0) return
    if (dx > 0 && start.left <= 4) el.scrollTo({ left: max, behavior: 'smooth' }) // back past first → last
    else if (dx < 0 && start.left >= max - 4) el.scrollTo({ left: 0, behavior: 'smooth' }) // forward past last → first
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen()
      setIsFullscreen(true)
    } else {
      document.exitFullscreen()
      setIsFullscreen(false)
    }
  }

  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null)
  function getClient() {
    if (!supabaseRef.current) supabaseRef.current = createClient()
    return supabaseRef.current
  }

  // Persist stage-contrast preference across sessions
  useEffect(() => {
    setHighContrast(localStorage.getItem('oncue-stage') === '1')
  }, [])

  // Visual metronome — shared, on-by-default preference (see use-pulse)
  const { pulseOn, pulsePrompt, togglePulse, answerPulsePrompt } = usePulsePref()
  function toggleContrast() {
    setHighContrast(h => {
      localStorage.setItem('oncue-stage', h ? '0' : '1')
      return !h
    })
  }

  function handleInstrumentChange(instr: string) {
    setViewInstrument(instr)
    // Lazy builder — must call .then() or the instrument preference never saves.
    getClient().from('profiles').update({ instrument: instr }).eq('id', userId).then(
      ({ error }) => { if (error) console.error('[live] instrument save failed', error) },
      (e) => console.error('[live] instrument save failed', e),
    )
  }

  const sectionCounts = songs.map(s => s.sections.length)

  // session_state can point past the current chart after a shrink (chart
  // re-uploaded with fewer songs), so clamp before ANY indexing.
  const { song: safeSongIdx, section: safeSectionIdx } = clampPosition(sectionCounts, { song: songIdx, section: sectionIdx })
  const currentSong = songs[safeSongIdx]
  const currentSection = currentSong?.sections[safeSectionIdx]
  const nextStop = stepSection(sectionCounts, { song: safeSongIdx, section: safeSectionIdx }, 1)
  const prevStop = stepSection(sectionCounts, { song: safeSongIdx, section: safeSectionIdx }, -1)

  // Where we are RIGHT NOW. State only catches up on the next render, and two
  // quick presses must each count from the one before.
  const positionRef = useRef<LivePosition>({ song: safeSongIdx, section: safeSectionIdx })

  // Moves save behind the scenes, so a press never waits for the last one.
  const [saveFailed, setSaveFailed] = useState(false)
  const saverRef = useRef<ReturnType<typeof createPositionSaver> | null>(null)
  function getSaver() {
    if (!saverRef.current) {
      saverRef.current = createPositionSaver(getClient, serviceId, userId, ok => setSaveFailed(!ok))
    }
    return saverRef.current
  }

  function show(p: LivePosition) {
    positionRef.current = p
    setSongIdx(p.song)
    setSectionIdx(p.section)
  }

  /** Our own move: on screen at once, then saved for everyone else. */
  function moveTo(p: LivePosition | null) {
    if (!p) return
    show(p)
    setNotesOpen(false)
    getSaver().push(p)
  }

  // The buttons move by section, the pedal by song. While an impromptu covers
  // the chart the buttons are hidden, so the pedal rests too; otherwise it
  // would skip songs nobody can see.
  const goNext = () => moveTo(stepSection(sectionCounts, positionRef.current, 1))
  const goPrev = () => moveTo(stepSection(sectionCounts, positionRef.current, -1))
  const jumpToSong = (si: number) => moveTo({ song: si, section: 0 })
  usePedal(action => {
    if (impromptu) return
    moveTo(stepSong(sectionCounts, positionRef.current, action === 'next' ? 1 : -1))
  })

  // Quick slide + short buzz whenever Live moves, whoever moved it. Animated in
  // place (no remount), so the beat pulse on the card keeps its phase.
  const slideRef = useRef<HTMLDivElement | null>(null)
  const shownRef = useRef<LivePosition>({ song: safeSongIdx, section: safeSectionIdx })
  useEffect(() => {
    const was = shownRef.current
    if (was.song === safeSongIdx && was.section === safeSectionIdx) return
    shownRef.current = { song: safeSongIdx, section: safeSectionIdx }
    const forward = safeSongIdx > was.song || (safeSongIdx === was.song && safeSectionIdx > was.section)
    navigator.vibrate?.(30) // Android only; iPhones don't have it
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    slideRef.current?.animate(
      [{ transform: `translateX(${forward ? 28 : -28}px)`, opacity: 0.3 }, { transform: 'none', opacity: 1 }],
      { duration: 150, easing: 'cubic-bezier(0, 0, 0.2, 1)' },
    )
  }, [safeSongIdx, safeSectionIdx])

  useEffect(() => {
    let retryTimeout: ReturnType<typeof setTimeout> | undefined
    let cancelled = false
    let currentChannel: ReturnType<ReturnType<typeof createClient>['channel']> | null = null

    // session_state can point past the current chart after a shrink — clamp on
    // receipt so state never holds an out-of-range index.
    const clampAndSet = (rawSong: number, rawSec: number) => {
      show(clampPosition(sectionCounts, { song: rawSong, section: rawSec }))
      setSaveFailed(false) // back in step with everyone
    }

    // Catch-up: any missed moves (dropped connection, subscribe gap after SSR)
    // are recovered by refetching the authoritative row.
    async function refetchState() {
      const { data } = await getClient()
        .from('session_state')
        .select('current_song_index, current_section_index, impromptu_library_song_id, impromptu_key')
        .eq('service_id', serviceId)
        .single()
      if (data) {
        // A move of ours that is still on its way is newer than this row.
        if (!getSaver().busy()) clampAndSet(data.current_song_index, data.current_section_index)
        applyImpromptu(
          (data as { impromptu_library_song_id?: string | null }).impromptu_library_song_id ?? null,
          (data as { impromptu_key?: string | null }).impromptu_key ?? null,
        )
      }
    }

    // One retry timer only. CHANNEL_ERROR and TIMED_OUT can both fire, and
    // removeChannel emits CLOSED — without this guard each would stack a new
    // channel. Also retries on CLOSED, which the old code never did.
    function scheduleReconnect() {
      if (cancelled || retryTimeout) return
      setSyncStatus('reconnecting')
      retryTimeout = setTimeout(() => {
        retryTimeout = undefined
        if (cancelled) return
        if (currentChannel) getClient().removeChannel(currentChannel)
        subscribe()
      }, 3000)
    }

    function subscribe() {
      if (cancelled) return
      let active = true // ignore late callbacks from a channel we've superseded
      const channel = getClient()
        .channel(`session:${serviceId}`)
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'session_state',
          filter: `service_id=eq.${serviceId}`,
        }, payload => {
          const state = payload.new as {
            current_song_index?: number
            current_section_index?: number
            updated_by?: string | null
            impromptu_library_song_id?: string | null
            impromptu_key?: string | null
          }
          // Impromptu changes apply for everyone, even our own echo (harmless no-op)
          if ('impromptu_library_song_id' in state) {
            applyImpromptu(state.impromptu_library_song_id ?? null, state.impromptu_key ?? null)
          }
          if (state.updated_by === userId) return // own move, already applied locally
          if (typeof state.current_song_index === 'number' && typeof state.current_section_index === 'number') {
            getSaver().cancel() // someone else moved: theirs is the latest
            clampAndSet(state.current_song_index, state.current_section_index)
            setNotesOpen(false)
            setSyncStatus('live')
          }
        })
        .subscribe(status => {
          if (cancelled || !active) return
          if (status === 'SUBSCRIBED') {
            if (retryTimeout) { clearTimeout(retryTimeout); retryTimeout = undefined }
            setSyncStatus('live')
            refetchState()
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setSyncStatus(status === 'CLOSED' ? 'offline' : 'reconnecting')
            active = false // this channel is done; a later CLOSED from it is ignored
            scheduleReconnect()
          }
        })
      currentChannel = channel
    }

    subscribe()

    // Browser regained network: realtime will reconnect, but refetch immediately
    // so the device catches up without waiting for the next move.
    const onOnline = () => refetchState()
    window.addEventListener('online', onOnline)

    return () => {
      cancelled = true
      if (retryTimeout) clearTimeout(retryTimeout)
      window.removeEventListener('online', onOnline)
      if (currentChannel) getClient().removeChannel(currentChannel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId, userId])

  if (songs.length === 0) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-white font-semibold">No songs found in this service.</p>
        <p className="text-zinc-500 text-sm">The chart may have been parsed incorrectly. An admin can delete and re-upload it.</p>
        <Link href={`/services/${serviceId}`} className="text-purple-400 text-sm mt-2">← Back to the service</Link>
      </div>
    )
  }

  // v19: tempo comes from tempoBySongId, not chordsBySongId. Same bug as in
  // My Part — a song without a reviewed chord sheet had no tempo here either,
  // so the pulse silently did nothing for exactly the songs a leader had just
  // set a tempo on in rehearsal. Live is read-only for tempo; it only needed
  // the read path fixed.
  const currentBpm = currentSong ? tempoBySongId[currentSong.id]?.tempoBpm ?? null : null

  // Pad key = what the band is SOUNDING in this section: the chart key, moved
  // by any mid-song key change (v16), or the shared impromptu key.
  const padKey = impromptu
    ? (impromptu.sharedKey ?? impromptu.storedKey)
    : currentSong
      ? effectiveSectionKeys(currentSong.scale, currentSong.sections.map(s => s.key_change ?? null))[safeSectionIdx] ?? currentSong.scale
      : null

  const myInstruction = currentSection?.instructions.find(i => i.instrument === viewInstrument)
  const isMyIntro = myInstruction?.is_intro ?? false
  const nextSectionLabel = nextStop ? songs[nextStop.song].sections[nextStop.section]?.label ?? null : null
  const nextSongTitle = nextStop && nextStop.song !== safeSongIdx ? songs[nextStop.song].title : null
  const shownStatus = saveFailed ? 'offline' : syncStatus
  // Modulation heads-up: warn one section EARLY (same song only)
  const nextKeyChange = nextStop && nextStop.song === safeSongIdx
    ? songs[nextStop.song].sections[nextStop.section]?.key_change ?? null
    : null

  const hc = highContrast
  const bg = hc ? 'bg-white' : 'bg-black'
  const fg = hc ? 'text-black' : 'text-white'
  const dim = hc ? 'text-zinc-500' : 'text-zinc-500'
  const cardBg = hc ? 'bg-zinc-100 border border-zinc-200' : 'bg-zinc-900'
  const dimCard = hc ? 'bg-zinc-200' : 'bg-black border border-zinc-800'
  const borderB = hc ? 'border-zinc-300' : 'border-zinc-800'

  return (
    <div data-stage className={`h-screen overflow-hidden ${bg} ${fg} flex flex-col select-none`}>

      {/* Running order — EVERY song, FULL title (no truncation), wraps; next is ringed + tagged */}
      <div className={`border-b ${borderB} shrink-0 px-3 py-2`}>
        <div className="flex flex-wrap gap-1.5 items-center">
          <Link href={`/services/${serviceId}`} aria-label="Back to service"
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${hc ? 'bg-zinc-200 text-zinc-600' : 'bg-zinc-800 text-zinc-400'}`}>
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </Link>

          {songs.map((song, si) => {
            const isPast = si < safeSongIdx
            const isActive = si === safeSongIdx
            const isNext = si === safeSongIdx + 1
            return (
              <button key={song.id} onClick={() => jumpToSong(si)}
                className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-semibold leading-tight text-left transition-all active:scale-95 ${
                  isActive
                    ? (hc ? 'bg-black text-white' : 'bg-white text-black')
                    : isNext
                      ? (hc ? 'bg-purple-100 text-purple-900 ring-2 ring-purple-500' : 'bg-zinc-800 text-white ring-2 ring-purple-500')
                      : isPast
                        ? (hc ? 'bg-zinc-100 text-zinc-400' : 'bg-zinc-950 text-zinc-600')
                        : (hc ? 'bg-zinc-200 text-zinc-700' : 'bg-zinc-800 text-zinc-300')
                }`}>
                {isNext && (
                  <span className={`shrink-0 text-[9px] font-black uppercase tracking-[0.18em] ${hc ? 'text-purple-700' : 'text-purple-400'}`}>Next</span>
                )}
                <span>{song.title}</span>
                {song.scale && (
                  <span className={`shrink-0 text-[9px] font-black px-1 py-0.5 rounded ${
                    isActive ? 'bg-purple-600 text-white' : isPast ? 'opacity-60' : (hc ? 'text-purple-700' : 'text-purple-400')
                  }`}>{song.scale}</span>
                )}
              </button>
            )
          })}

          {/* Sync status */}
          <div className="flex items-center gap-1 ml-auto shrink-0">
            <div className={`w-1.5 h-1.5 rounded-full ${
              shownStatus === 'live' ? 'bg-green-500' :
              shownStatus === 'reconnecting' ? 'bg-amber-400 animate-pulse' : 'bg-red-500'
            }`} />
            <span className={`text-[9px] font-medium ${dim}`}>
              {shownStatus === 'live' ? 'LIVE' : shownStatus === 'reconnecting' ? 'SYNC' : 'OFF'}
            </span>
          </div>
        </div>
      </div>

      {/* Ambient pad — follows the section key and the song's tempo */}
      <PadControl targetKey={padKey} bpm={currentBpm} hc={hc} bottom="170px" />

      {/* Floating fullscreen button */}
      <button
        onClick={toggleFullscreen}
        className={`fixed right-3 z-20 w-8 h-8 rounded-full border flex items-center justify-center transition-colors active:scale-95 ${
          hc ? 'bg-zinc-100 border-zinc-300 text-zinc-600' : 'bg-zinc-900/90 border-zinc-700 text-zinc-400 hover:text-white'
        }`}
        style={{ bottom: '130px' }}
        aria-label="Toggle fullscreen"
      >
        {isFullscreen ? (
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 9L4 4m0 0l5 0m-5 0l0 5M15 9l5-5m0 0l-5 0m5 0l0 5M9 15l-5 5m0 0l5 0m-5 0l0-5M15 15l5 5m0 0l-5 0m5 0l0-5" />
          </svg>
        ) : (
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
          </svg>
        )}
      </button>

      {impromptu ? (
        /* Impromptu live share overlays the chart until anyone ends it */
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="px-4 pt-3 pb-[248px] max-w-2xl mx-auto w-full">
            <div className={`mb-3 rounded-xl px-3 py-2.5 border ${hc ? 'bg-amber-100 border-amber-300' : 'bg-amber-950/60 border-amber-900'}`}>
              <p className={`text-[10px] font-bold uppercase tracking-widest ${hc ? 'text-amber-700' : 'text-amber-400'}`}>
                ● Impromptu · shared live
              </p>
              <p className={`text-lg font-bold leading-tight ${fg}`}>{impromptu.title}</p>
            </div>
            <ChordSheetViewer
              key={`${impromptu.librarySongId}:${impromptu.sharedKey ?? ''}`}
              body={impromptu.body}
              storedKey={impromptu.storedKey}
              // A shared key is the key the leader is ACTUALLY singing in right
              // now (detected or chosen on /identify) — it beats a personal
              // preference. Until v21 every share carried null, so nothing
              // changes for the old "share live" button.
              initialKey={impromptu.sharedKey ?? prefsByLibraryId[impromptu.librarySongId]}
              librarySongId={impromptu.librarySongId}
              userId={userId}
              highContrast={hc}
              instrument={viewInstrument}
              preferredKey={preferredKey}
            />
          </div>
        </div>
      ) : (<>
      {/* Main content — swipe between Chart and Chords on phones; side-by-side on large screens */}
      <div
        ref={swipeRef}
        onScroll={hasAnyChords ? onSwipeScroll : undefined}
        onTouchStart={hasAnyChords ? onPaneTouchStart : undefined}
        onTouchEnd={hasAnyChords ? onPaneTouchEnd : undefined}
        className={`flex-1 min-h-0 ${hasAnyChords
          ? 'flex overflow-x-auto snap-x snap-mandatory no-scrollbar sm:grid sm:grid-cols-2 sm:overflow-x-hidden'
          : 'flex flex-col'}`}
      >
      {/* sm not lg: unfolded foldables (~670–840px CSS) get both panes live */}
      <div className={hasAnyChords ? 'min-w-full sm:min-w-0 snap-center overflow-y-auto h-full' : 'flex-1 min-h-0 overflow-y-auto'}>
      <div ref={slideRef} className="flex flex-col px-4 pt-3 pb-[248px] max-w-2xl mx-auto w-full gap-3">

        <div className="flex items-center gap-2">
          <span className={`font-bold text-base leading-tight ${fg}`}>{currentSong?.title}</span>
          {currentSong?.scale && (
            <span className={`text-sm font-black px-2.5 py-0.5 rounded-lg shrink-0 ${hc ? 'bg-black text-white' : 'bg-purple-600 text-white'}`}>
              {currentSong.scale}
            </span>
          )}
          {currentSong?.medley_group && <span className={`text-xs shrink-0 ${dim}`}>MEDLEY</span>}
          {currentSong?.reference_links[0] && (
            <a href={currentSong.reference_links[0]} target="_blank" rel="noopener noreferrer"
              className={`ml-auto shrink-0 ${dim}`} aria-label="Reference track">
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V9.38a8.16 8.16 0 004.77 1.52V7.45a4.85 4.85 0 01-1-.76z"/>
              </svg>
            </a>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <h3 className={`text-[32px] leading-tight font-black uppercase tracking-wide ${fg}`}>{currentSection?.label}</h3>
          {isMyIntro && (
            <span className="text-[13px] font-bold px-2 py-0.5 rounded-lg bg-orange-500 text-white animate-pulse shrink-0">YOUR INTRO</span>
          )}
          {currentSection?.key_change && (
            <span className="text-[13px] font-black px-2 py-0.5 rounded-lg bg-amber-500 text-black shrink-0">
              KEY → {currentSection.key_change}
            </span>
          )}
          {currentBpm !== null && (
            <button
              onClick={togglePulse}
              className={`ml-auto shrink-0 flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold transition-colors ${
                pulseOn
                  ? 'bg-amber-600 text-white'
                  : (hc ? 'bg-zinc-200 text-zinc-600' : 'bg-zinc-800 text-zinc-400')
              }`}
              title="Pulse your card at the song's tempo"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${pulseOn ? 'bg-white' : 'bg-amber-500'}`}
                style={pulseOn ? { animation: `oncue-beat ${60 / currentBpm}s linear infinite` } : undefined} />
              {currentBpm} bpm
            </button>
          )}
        </div>

        {/* One-time ask: pulse defaults on — keep or turn off (per device) */}
        {pulsePrompt && currentBpm !== null && (
          <PulsePrompt hc={hc} onAnswer={answerPulsePrompt} />
        )}

        {viewInstrument && (
          <div className={`relative overflow-hidden rounded-2xl px-4 py-3.5 ${isMyIntro
            ? (hc ? 'border-2 border-orange-500 bg-orange-50' : 'border-2 border-orange-500 bg-zinc-900')
            : cardBg
          }`}>
            {pulseOn && currentBpm !== null && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-2xl bg-amber-500/60"
                style={{ animation: `oncue-beat ${60 / currentBpm}s linear infinite` }}
              />
            )}
            <p className={`relative text-[10px] font-semibold uppercase tracking-widest mb-1.5 ${dim}`}>{viewInstrument}</p>
            <p className={`relative text-base font-semibold leading-snug ${fg}`}>{myInstruction?.text || 'Nothing written'}</p>
          </div>
        )}

        <div className="space-y-1.5">
          {currentSection?.instructions
            .filter(i => i.instrument !== viewInstrument)
            .map(instr => (
              <div key={instr.instrument} className={`rounded-xl px-3 py-2.5 flex gap-3 items-start ${dimCard}`}>
                <span className={`text-[9px] font-bold uppercase tracking-widest shrink-0 mt-0.5 w-16 ${dim}`}>{instr.instrument}</span>
                <span className={`text-xs leading-snug ${hc ? 'text-zinc-500' : 'text-zinc-400'}`}>{instr.text || 'Nothing written'}</span>
              </div>
            ))}
        </div>

        {currentSection?.comments && (
          <div>
            <button onClick={() => setNotesOpen(o => !o)}
              className={`flex items-center gap-1.5 text-xs font-medium ${dim}`}>
              <svg className={`w-3.5 h-3.5 transition-transform ${notesOpen ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
              Conductor notes
            </button>
            {notesOpen && (
              <div className={`mt-2 rounded-xl px-3 py-2.5 text-xs leading-relaxed ${hc ? 'bg-yellow-50 border border-yellow-300 text-zinc-700' : 'bg-zinc-900 border border-zinc-700 text-zinc-300'}`}>
                {currentSection.comments}
              </div>
            )}
          </div>
        )}

        {(nextSectionLabel || nextSongTitle) && (
          <p className={`text-[13px] ${dim}`}>
            Next: {[nextSongTitle, nextSectionLabel].filter(Boolean).join(' · ')}
            {nextKeyChange && (
              <span className="ml-1.5 text-[13px] font-black px-1.5 py-0.5 rounded-lg bg-amber-500 text-black">
                KEY → {nextKeyChange}
              </span>
            )}
          </p>
        )}
      </div>
      </div>

      {/* Chords pane */}
      {hasAnyChords && currentSong && (
        <div className="min-w-full sm:min-w-0 snap-center overflow-y-auto h-full sm:border-l sm:border-zinc-800">
          <div className="px-4 pt-3 pb-[248px] max-w-2xl mx-auto w-full">
            <ChordsPane
              key={currentSong.id}
              songTitle={currentSong.title}
              chartLabels={currentSong.sections.map(s => s.label)}
              chartKeyChanges={currentSong.sections.map(s => s.key_change ?? null)}
              attachHref={`/library?attachSong=${currentSong.id}&attachService=${serviceId}&attachTitle=${encodeURIComponent(currentSong.title)}`}
              chords={chordsBySongId[currentSong.id] ?? null}
              songScale={currentSong.scale}
              initialKey={
                chordsBySongId[currentSong.id]
                  ? prefsByLibraryId[chordsBySongId[currentSong.id].librarySongId] ?? null
                  : null
              }
              userId={userId}
              currentSectionIdx={Math.min(sectionIdx, (currentSong.sections.length || 1) - 1)}
              highContrast={hc}
              canMapSections={canMapSections}
              instrument={viewInstrument}
              preferredKey={preferredKey}
            />
          </div>
        </div>
      )}
      </div>

      {/* Chart / Chords pane switcher (phones) */}
      {hasAnyChords && (
        <div className="sm:hidden fixed left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 rounded-full border p-0.5 bg-zinc-900/95 border-zinc-700"
          style={{ bottom: '118px' }}>
          <button onClick={() => scrollToPane(0)}
            className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wide ${
              paneIdx === 0 ? 'bg-white text-black' : 'text-zinc-400'
            }`}>
            Chart
          </button>
          <button onClick={() => scrollToPane(1)}
            className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wide ${
              paneIdx === 1 ? 'bg-white text-black' : 'text-zinc-400'
            }`}>
            Chords
          </button>
        </div>
      )}
      </>)}

      {/* Fixed bottom controls */}
      <div className={`fixed bottom-0 left-0 right-0 border-t ${borderB} ${bg} px-4 pt-2.5 pb-4`}>
        {impromptu ? (
          <div className="flex items-center gap-3">
            <p className={`text-xs flex-1 min-w-0 truncate ${dim}`}>
              Everyone is seeing &ldquo;{impromptu.title}&rdquo;
            </p>
            <button
              onClick={endImpromptu}
              disabled={endingImpromptu}
              className="shrink-0 rounded-xl px-4 py-3 font-semibold text-sm bg-amber-600 text-white disabled:opacity-50 active:scale-95 transition-transform"
            >
              {endingImpromptu ? 'Ending…' : 'End impromptu'}
            </button>
          </div>
        ) : (<>
        {/* Instrument selector */}
        <div className="flex items-center gap-1.5 mb-2.5 overflow-x-auto no-scrollbar">
          {instruments.map(instr => (
            <button key={instr} onClick={() => handleInstrumentChange(instr)}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide transition-all active:scale-95 ${
                instr === viewInstrument
                  ? (hc ? 'bg-black text-white' : 'bg-white text-black')
                  : (hc ? 'bg-zinc-200 text-zinc-600' : 'bg-zinc-800 text-zinc-400')
              }`}>
              {instr}
            </button>
          ))}
          {/* Leader went off-chart? Identify the song and push it live from here. */}
          <Link href={`/identify?from=/services/${serviceId}/live`}
            className={`ml-auto shrink-0 rounded-lg px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide active:scale-95 ${hc ? 'bg-amber-200 text-amber-900' : 'bg-amber-950 text-amber-400'}`}>
            ♪ Identify
          </Link>
          <button onClick={toggleContrast}
            className={`shrink-0 rounded-lg px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide active:scale-95 ${hc ? 'bg-black text-white' : 'bg-zinc-800 text-zinc-400'}`}>
            {hc ? 'Stage off' : 'Stage'}
          </button>
        </div>

        {/* Prev / Next */}
        <div className="flex gap-3">
          <button
            onPointerDown={() => setPressing('prev')}
            onPointerUp={() => { setPressing(null); goPrev() }}
            onPointerLeave={() => setPressing(null)}
            disabled={!prevStop}
            className={`flex-1 rounded-xl py-3.5 font-semibold text-base disabled:opacity-30 transition-transform ${
              pressing === 'prev' ? 'scale-95' : 'scale-100'
            } ${hc ? 'bg-zinc-200 text-black' : 'bg-zinc-800 text-white'}`}
          >
            Prev
          </button>
          <button
            onPointerDown={() => setPressing('next')}
            onPointerUp={() => { setPressing(null); goNext() }}
            onPointerLeave={() => setPressing(null)}
            disabled={!nextStop}
            className={`flex-1 rounded-xl py-3.5 font-bold text-base disabled:opacity-30 transition-transform ${
              pressing === 'next' ? 'scale-95' : 'scale-100'
            } ${hc ? 'bg-black text-white' : 'bg-white text-black'}`}
          >
            Next
          </button>
        </div>
        </>)}
      </div>
    </div>
  )
}
