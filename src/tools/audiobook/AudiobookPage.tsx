// The Book to Audiobook page, served at /published/audiobook. See README.md in this folder.
// Steps: pick text, pick or clone a voice, make MP3s. All processing happens in the visitor's browser.
import { useEffect, useRef, useState } from 'react'
import { clean, readBook, planParts, type Book, type Part } from './book'
import { decodeAudio, deleteVoice, listVoices, saveVoice, type SavedVoice } from './voiceStore'
import type { WorkerRequest, WorkerResponse } from './tts.worker'
import { PRESET_VOICES } from './presetVoices'

const BUILT_IN = ['alba', 'anna', 'michael']
const DEFAULT_VOICE = `preset:${PRESET_VOICES[0].file}`
const label = (name: string) => name[0].toUpperCase() + name.slice(1)

// Higher values vary the intonation more; too high and the speech gets unstable.
const DELIVERY = [
  { name: 'Steady', value: 0.3 },
  { name: 'Natural', value: 0.6 },
  { name: 'Expressive', value: 0.8 },
]

// Time estimates: speech length per character, and a first guess at this computer's speed.
const CHARS_PER_AUDIO_SECOND = 16
const SPEED_KEY = 'audiobook-seconds-per-char'
const secondsPerChar = () => Number(localStorage.getItem(SPEED_KEY)) || 0.06

function duration(seconds: number): string {
  if (seconds < 45) return 'less than a minute'
  const minutes = Math.round(seconds / 60)
  if (minutes < 2) return 'about a minute'
  if (minutes < 60) return `about ${minutes} minutes`
  return `about ${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

// Generating speech is too heavy for phones, so they get a short notice instead.
const isPhone =
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))

interface Output {
  name: string
  url: string
  seconds: number
}

const card = 'rounded-2xl border-2 border-primary-blue/50 bg-primary-blue/10 p-5'
const field = 'rounded-lg border border-primary-blue/50 bg-ink-dark px-3 py-2 text-page-on-green'
const primary =
  'rounded-full bg-primary-blue px-5 py-2 text-sm font-semibold text-white shadow-md hover:opacity-90 disabled:opacity-40'
const secondary =
  'rounded-full border border-primary-pink px-4 py-2 text-sm font-semibold text-primary-pink hover:bg-primary-pink/20 disabled:opacity-40'

export default function AudiobookPage() {
  const worker = useRef<Worker | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const abort = useRef<((reason: Error) => void) | null>(null)
  const presetCache = useRef(new Map<string, Float32Array>())
  const clock = useRef({ download: '', downloadStart: 0, speechStart: 0 })

  const [book, setBook] = useState<Book | null>(null)
  const [pasted, setPasted] = useState('')
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(1)
  const [byChapter, setByChapter] = useState(true)
  const [fileName, setFileName] = useState('')

  const [voices, setVoices] = useState<SavedVoice[]>([])
  const [selected, setSelected] = useState(DEFAULT_VOICE)
  const [delivery, setDelivery] = useState(DELIVERY[1].value)
  const [newName, setNewName] = useState('My voice')
  const [recording, setRecording] = useState(false)
  const [consent, setConsent] = useState(false)

  const [busy, setBusy] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [finishAt, setFinishAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [error, setError] = useState('')
  const [outputs, setOutputs] = useState<Output[]>([])
  const [preview, setPreview] = useState('')

  useEffect(() => {
    listVoices().then(setVoices).catch(() => setError('Saved voices are unavailable in this browser window.'))
    return () => worker.current?.terminate()
  }, [])

  // Closing the tab stops the job, so ask first. The timer keeps "time left" counting down.
  useEffect(() => {
    if (!busy) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => {
      window.removeEventListener('beforeunload', warn)
      window.clearInterval(timer)
    }
  }, [busy])

  useEffect(() => {
    const title = document.title
    if (busy) document.title = progress === null ? busy : `${Math.round(progress * 100)}% · ${busy}`
    return () => {
      document.title = title
    }
  }, [busy, progress])

  function onDownload(name: string, fraction: number) {
    const c = clock.current
    if (c.download !== name) {
      c.download = name
      c.downloadStart = Date.now()
    }
    setBusy(`${name} (first time only)`)
    setProgress(fraction)
    const elapsed = Date.now() - c.downloadStart
    setFinishAt(fraction > 0.03 && elapsed > 1000 ? Date.now() + (elapsed * (1 - fraction)) / fraction : null)
  }

  function onSpeechProgress(done: number, total: number) {
    if (done === 0) clock.current.speechStart = Date.now()
    let perChar = secondsPerChar()
    if (done > 0) {
      perChar = (Date.now() - clock.current.speechStart) / 1000 / done
      // Very short jobs give a misleading speed, so only longer stretches are remembered.
      if (done >= 200) localStorage.setItem(SPEED_KEY, String(perChar))
    }
    setBusy('Making audio')
    setProgress(total ? done / total : 0)
    setFinishAt(Date.now() + (total - done) * perChar * 1000)
  }

  /** Send one request and resolve on its final reply. */
  function ask(request: WorkerRequest, onPart?: (part: Extract<WorkerResponse, { type: 'part' }>) => void) {
    worker.current ??= new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' })
    const w = worker.current
    return new Promise<WorkerResponse>((resolve, reject) => {
      abort.current = reject
      const fail = (reason: Error) => {
        w.terminate()
        worker.current = null
        reject(reason)
      }
      w.onerror = (e) => fail(new Error(e.message || 'The speech engine could not start.'))
      w.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.type === 'download') onDownload(data.label, data.fraction)
        else if (data.type === 'progress') onSpeechProgress(data.done, data.total)
        else if (data.type === 'part') onPart?.(data)
        else if (data.type === 'error') fail(new Error(data.message))
        else resolve(data)
      }
      w.postMessage(request)
    })
  }

  async function job(name: string, work: () => Promise<void>) {
    setError('')
    setBusy(name)
    setProgress(null)
    setFinishAt(null)
    try {
      // A held lock keeps the browser from putting a background tab to sleep.
      if (navigator.locks) await navigator.locks.request('audiobook-job', work)
      else await work()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause)
      if (message !== 'cancelled') setError(message)
    } finally {
      setBusy('')
      setProgress(null)
      setFinishAt(null)
    }
  }

  function cancel() {
    worker.current?.terminate()
    worker.current = null
    abort.current?.(new Error('cancelled'))
  }

  async function clone(audio: Blob): Promise<Float32Array> {
    const reply = await ask({ type: 'clone', samples: await decodeAudio(audio) })
    if (reply.type !== 'cloned') throw new Error('Cloning failed.')
    return reply.voice
  }

  const addVoice = (audio: Blob) =>
    job('Learning your voice', async () => {
      const voice: SavedVoice = { id: crypto.randomUUID(), name: newName.trim() || 'My voice', voice: await clone(audio) }
      await saveVoice(voice)
      setVoices(await listVoices())
      setSelected(`saved:${voice.id}`)
    })

  async function toggleRecording() {
    if (recording) {
      recorder.current?.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const chunks: Blob[] = []
      const r = new MediaRecorder(stream)
      r.ondataavailable = (e) => chunks.push(e.data)
      const limit = window.setTimeout(() => r.state === 'recording' && r.stop(), 20_000)
      r.onstop = () => {
        window.clearTimeout(limit)
        stream.getTracks().forEach((t) => t.stop())
        setRecording(false)
        void addVoice(new Blob(chunks, { type: r.mimeType }))
      }
      r.start()
      recorder.current = r
      setRecording(true)
    } catch {
      setError('Could not use the microphone. Allow access, or upload a recording instead.')
    }
  }

  async function resolveVoice(): Promise<string | Float32Array> {
    const [kind, id] = selected.split(/:(.*)/s)
    if (kind === 'saved') {
      const saved = voices.find((v) => v.id === id)
      if (!saved) throw new Error('Choose a voice first.')
      return saved.voice
    }
    if (kind === 'preset') {
      let voice = presetCache.current.get(id)
      if (!voice) {
        const response = await fetch(id)
        if (!response.ok) throw new Error(`Could not load the voice file ${id}`)
        voice = await clone(await response.blob())
        presetCache.current.set(id, voice)
      }
      return voice
    }
    return id
  }

  const previewVoice = () =>
    job('Making a preview', async () => {
      const voice = await resolveVoice()
      const text = 'Hello! Are you ready for a story? This is how your audiobook will sound.'
      await ask({ type: 'run', voice, temperature: delivery, parts: [{ name: 'preview', text }] }, (part) =>
        setPreview((old) => {
          if (old) URL.revokeObjectURL(old)
          return URL.createObjectURL(part.blob)
        }),
      )
    })

  async function openBook(file: File) {
    setBook(null)
    await job('Reading the book', async () => {
      const next = await readBook(file)
      setBook(next)
      setFrom(1)
      setTo(next.units.length)
    })
  }

  const pastedText = clean(pasted)
  const source: Book | null =
    book ?? (pastedText ? { title: 'My audio', unit: 'section', units: [pastedText], chapters: [] } : null)
  const first = book ? Math.max(0, Math.min(from, book.units.length) - 1) : 0
  const last = book ? Math.max(first, Math.min(to, book.units.length) - 1) : 0
  const characters = source?.units.slice(first, last + 1).reduce((n, u) => n + u.length, 0) ?? 0

  const convert = () =>
    job('Getting ready', async () => {
      if (!source) return
      const voice = await resolveVoice()
      const chapters = byChapter && source.chapters.length > 1
      const parts: Part[] = planParts(fileName.trim() || source.title, source, first, last, chapters)
      if (!parts.length) throw new Error('There is no text in that range.')

      // Each file appears as soon as it is ready, so long books can be downloaded piece by piece.
      await ask({ type: 'run', voice, temperature: delivery, parts }, (part) => {
        const output = { name: part.name, url: URL.createObjectURL(part.blob), seconds: part.seconds }
        setOutputs((old) => [...old, output])
      })
    })

  if (isPhone) {
    return (
      <main className="min-h-screen bg-page-bg p-8 text-page-on-green">
        <h1 className="font-display text-2xl font-bold text-primary-blue">Book to Audiobook</h1>
        <p className="mt-3">
          Making audio needs a desktop or laptop computer. To listen on this phone, save the MP3 to Google Drive on your
          computer, then open it in the Drive app here.
        </p>
        <a href="/published" className="mt-4 inline-block underline">
          Back to Published Projects
        </a>
      </main>
    )
  }

  return (
    <main className={`min-h-screen bg-page-bg px-6 py-10 text-page-on-green ${busy ? 'pb-80' : ''}`}>
      <div className="mx-auto max-w-2xl space-y-5">
        <header>
          <a href="/published" className="text-sm text-page-muted underline">
            Back to Published Projects
          </a>
          <h1 className="mt-3 font-display text-3xl font-bold text-primary-blue">Book to Audiobook</h1>
          <p className="mt-2 text-sm">
            Free, English only, and private: the voice model runs on your own computer, so your books and recordings are
            never uploaded. The first use downloads about 220 MB.
          </p>
          <p className="mt-2 text-sm">
            Save your MP3s to Google Drive to share them between your phone and computer.
          </p>
        </header>

        <section className={card}>
          <h2 className="mb-3 font-display text-xl">1. Text</h2>
          <input
            type="file"
            accept=".pdf,.epub"
            disabled={!!busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void openBook(file)
            }}
          />
          {book ? (
            <div className="mt-3 space-y-3 text-sm">
              <p>
                <strong>{book.title}</strong> · {book.units.length} {book.unit}s
              </p>
              <label className="mr-4">
                From {book.unit}{' '}
                <input type="number" min={1} max={book.units.length} value={from} onChange={(e) => setFrom(Number(e.target.value))} className={`${field} w-24`} />
              </label>
              <label>
                to{' '}
                <input type="number" min={1} max={book.units.length} value={to} onChange={(e) => setTo(Number(e.target.value))} className={`${field} w-24`} />
              </label>
              {book.chapters.length > 1 && (
                <label className="block">
                  <input type="checkbox" checked={byChapter} onChange={(e) => setByChapter(e.target.checked)} /> One file per
                  chapter
                </label>
              )}
            </div>
          ) : (
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={4}
              placeholder="Or paste text here"
              className={`${field} mt-3 w-full`}
            />
          )}
        </section>

        <section className={card}>
          <h2 className="mb-3 font-display text-xl">2. Voice</h2>
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Voice" value={selected} onChange={(e) => setSelected(e.target.value)} disabled={!!busy} className={`${field} max-w-full`}>
              {voices.length > 0 && (
                <optgroup label="Your voices">
                  {voices.map((v) => (
                    <option key={v.id} value={`saved:${v.id}`}>
                      {v.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Narrators">
                {PRESET_VOICES.map((p) => (
                  <option key={p.file} value={`preset:${p.file}`}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Other built-in voices">
                {BUILT_IN.map((v) => (
                  <option key={v} value={`built-in:${v}`}>
                    {label(v)}
                  </option>
                ))}
              </optgroup>
            </select>
            <label className="text-sm">
              Delivery{' '}
              <select value={delivery} onChange={(e) => setDelivery(Number(e.target.value))} disabled={!!busy} className={field}>
                {DELIVERY.map((d) => (
                  <option key={d.name} value={d.value}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={secondary} disabled={!!busy} onClick={previewVoice}>
              Preview
            </button>
            {selected.startsWith('saved:') && (
              <button
                type="button"
                className="text-sm underline"
                disabled={!!busy}
                onClick={async () => {
                  await deleteVoice(selected.slice('saved:'.length))
                  setVoices(await listVoices())
                  setSelected(DEFAULT_VOICE)
                }}
              >
                Delete this voice
              </button>
            )}
          </div>
          {preview && <audio src={preview} controls autoPlay className="mt-3 w-full" />}

          <div className="mt-5 space-y-3 border-t border-primary-blue/40 pt-4 text-sm">
            <p className="text-base font-semibold">Use your own voice</p>
            <p>
              Record or upload 5 to 20 seconds of one person speaking in a quiet room. The audio copies the way you speak
              in the sample, so read with some life. For example:
            </p>
            <blockquote className="border-l-4 border-primary-pink pl-3 italic">
              “Oh, you won't believe what happened this morning! I opened the door, and there, right on the step, sat a
              tiny grey kitten. Now, what was I supposed to do?”
            </blockquote>
            <label className="block">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> This is my voice, or
              the speaker gave me permission.
            </label>
            <label className="block">
              Name this voice{' '}
              <input value={newName} onChange={(e) => setNewName(e.target.value)} className={field} />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={secondary} disabled={!consent || (!!busy && !recording)} onClick={toggleRecording}>
                {recording ? 'Stop recording' : 'Record'}
              </button>
              <label>
                or upload{' '}
                <input
                  type="file"
                  accept="audio/*"
                  disabled={!consent || !!busy || recording}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void addVoice(file)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
          </div>
        </section>

        <section className={card}>
          <h2 className="mb-3 font-display text-xl">3. Make the MP3</h2>
          <label className="mb-4 block text-sm">
            File name
            <span className="mt-1 flex items-center gap-2">
              <input
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                disabled={!!busy}
                placeholder={source?.title ?? 'My audio'}
                className={`${field} w-full`}
              />
              .mp3
            </span>
          </label>

          <p className="mb-4 text-sm text-page-muted">
            Download your files when they're ready. You can upload them to Google Drive to open them on your phone.
          </p>

          {characters > 0 && !busy && (
            <p className="mb-3 text-sm">
              This is {duration(characters / CHARS_PER_AUDIO_SECOND)} of audio and should take{' '}
              {duration(characters * secondsPerChar())} to make on this computer.
            </p>
          )}

          <button type="button" className={primary} disabled={!!busy || recording || !source} onClick={convert}>
            Make audio
          </button>
          {error && (
            <p className="mt-4 text-sm text-primary-pink" role="alert">
              {error}
            </p>
          )}

          {outputs.length > 0 && (
            <>
              <ul className="mt-4 space-y-3 text-sm">
                {outputs.map((o) => (
                  <li key={o.url}>
                    <p className="break-all">
                      {o.name} · {Math.floor(o.seconds / 60)}:{String(Math.floor(o.seconds % 60)).padStart(2, '0')}
                    </p>
                    <div className="mt-1 flex items-center gap-3">
                      <audio src={o.url} controls className="h-8" />
                      <a href={o.url} download={o.name} className={secondary}>
                        Download
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-sm">
                Download these before you close the tab. To listen on your phone, put them in{' '}
                <a href="https://drive.google.com" target="_blank" rel="noreferrer" className="underline">
                  Google Drive
                </a>{' '}
                and open them in the Drive app, signed in to the same account.
              </p>
            </>
          )}
        </section>

        <footer className="text-xs text-page-muted">
          Speech by Kyutai's Pocket TTS, browser version by thewh1teagle. Narrator recordings from the CSTR VCTK Corpus,
          University of Edinburgh. All CC BY 4.0. The narrators are not imitations of any broadcaster or actor. Do not use
          this tool to imitate anyone without their consent.
        </footer>
      </div>

      {busy && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-4 z-30 mx-auto max-w-xl rounded-2xl border-2 border-primary-pink bg-ink-dark p-5 text-sm shadow-2xl"
        >
          <p className="font-display text-lg">
            {busy}
            {progress !== null && ` · ${Math.round(progress * 100)}%`}
          </p>
          <progress value={progress ?? undefined} max={1} className="mt-2 w-full" />
          <p className="mt-2 font-semibold">
            {finishAt === null ? 'Working out how long this will take…' : `Time left: ${duration((finishAt - now) / 1000)}`}
          </p>
          <p className="mt-2">
            The voice model is running on your computer, so the time depends on how fast it is.{' '}
            <strong>Don't close or refresh this tab</strong>, and keep your computer awake. You can use other tabs and apps.
          </p>
          <p className="mt-2 text-page-muted">
            When it's done, download the file. You can put it in Google Drive to share it between your phone and computer.
          </p>
          {!recording && (
            <button type="button" className={`${secondary} mt-3`} onClick={cancel}>
              Cancel
            </button>
          )}
        </div>
      )}
    </main>
  )
}
