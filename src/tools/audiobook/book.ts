// Reading PDFs and EPUBs, and cutting text into pieces. PDF and ZIP libraries load only when needed.
// The feature set (page ranges, one file per chapter, text cleanup) follows the ideas in
// https://github.com/mostlyvirtual/book-to-audiobook, rewritten here for the browser.

export interface Book {
  title: string
  unit: 'page' | 'section'
  /** One entry per PDF page or EPUB section. */
  units: string[]
  /** Where each chapter starts, as an index into `units`. */
  chapters: { title: string; start: number }[]
}

export interface Part {
  name: string
  text: string
}

/** About 15 minutes of audio; long books are saved in pieces so finished work is kept. */
const MAX_PART_CHARS = 15_000

/** Tidy text for reading aloud. Blank lines become single newlines, which mark paragraphs. */
export function clean(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '')
    .replace(/\n{2,}/g, '\u0000')
    .replace(/\s+/g, ' ')
    .replace(/ ?\u0000 ?/g, '\n')
    .trim()
}

/** Drop page numbers and headers or footers that repeat across pages. */
function stripRunningLines(pages: string[][]): string[] {
  const key = (line: string) => line.replace(/\d+/g, '#').trim()
  const seen = new Map<string, number>()
  for (const lines of pages) {
    for (const k of new Set([...lines.slice(0, 2), ...lines.slice(-2)].map(key))) {
      seen.set(k, (seen.get(k) ?? 0) + 1)
    }
  }
  const threshold = Math.max(3, pages.length * 0.4)
  return pages.map((lines) =>
    clean(
      lines
        .filter((line, i) => {
          const edge = i < 2 || i >= lines.length - 2
          return !(edge && (/^\s*\d+\s*$/.test(line) || (seen.get(key(line)) ?? 0) >= threshold))
        })
        .join('\n'),
    ),
  )
}

async function readPdf(file: File): Promise<Book> {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const doc = await task.promise
  try {
    const pages: string[][] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent()
      let text = ''
      for (const item of content.items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '')
      }
      pages.push(text.split('\n').filter((l) => l.trim()))
    }

    const chapters: Book['chapters'] = []
    for (const item of (await doc.getOutline()) ?? []) {
      try {
        const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest
        if (!dest) continue
        const start = await doc.getPageIndex(dest[0])
        if (!chapters.some((c) => c.start === start)) chapters.push({ title: item.title, start })
      } catch {
        // A broken bookmark should not stop the book from loading.
      }
    }
    chapters.sort((a, b) => a.start - b.start)

    return { title: file.name.replace(/\.pdf$/i, ''), unit: 'page', units: stripRunningLines(pages), chapters }
  } finally {
    await task.destroy()
  }
}

async function readEpub(file: File): Promise<Book> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const parser = new DOMParser()
  const read = async (path: string) => {
    const entry = zip.file(path)
    if (!entry) throw new Error(`This EPUB is missing ${path}`)
    return entry.async('string')
  }

  const container = parser.parseFromString(await read('META-INF/container.xml'), 'application/xml')
  const opfPath = container.getElementsByTagName('rootfile')[0]?.getAttribute('full-path')
  if (!opfPath) throw new Error('This EPUB has no package file')
  const opf = parser.parseFromString(await read(opfPath), 'application/xml')
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''

  const hrefs = new Map<string, string>()
  for (const item of Array.from(opf.getElementsByTagName('item'))) {
    hrefs.set(item.getAttribute('id') ?? '', item.getAttribute('href') ?? '')
  }

  const units: string[] = []
  const chapters: Book['chapters'] = []
  for (const ref of Array.from(opf.getElementsByTagName('itemref'))) {
    const href = hrefs.get(ref.getAttribute('idref') ?? '')
    if (!href) continue
    const html = parser.parseFromString(await read(base + decodeURIComponent(href)), 'text/html')
    html.querySelectorAll('script, style, nav').forEach((el) => el.remove())
    const heading = html.querySelector('h1, h2, h3')?.textContent?.trim()
    html
      .querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, li, br, blockquote, tr')
      .forEach((el) => el.append('\n\n'))
    const text = clean(html.body?.textContent ?? '')
    if (!text) continue
    chapters.push({ title: heading || `Section ${units.length + 1}`, start: units.length })
    units.push(text)
  }

  const title = opf.getElementsByTagName('dc:title')[0]?.textContent?.trim()
  return { title: title || file.name.replace(/\.epub$/i, ''), unit: 'section', units, chapters }
}

export async function readBook(file: File): Promise<Book> {
  const book = /\.epub$/i.test(file.name) ? await readEpub(file) : await readPdf(file)
  if (!book.units.some((u) => u.trim())) {
    throw new Error('No readable text found. Scanned pages (pictures of text) are not supported.')
  }
  return book
}

function sentences(text: string): string[] {
  return text.match(/[^.!?\n]+(?:[.!?]+["'”’)]*|\n|$)\s*/g) ?? [text]
}

/** Group sentences into pieces of at most `size` characters. */
export function chunkText(text: string, size = 400): string[] {
  const out: string[] = []
  let current = ''
  for (const sentence of sentences(text)) {
    if (current && current.length + sentence.length > size) {
      out.push(current)
      current = ''
    }
    current += sentence
  }
  out.push(current)
  return out.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s))
}

const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)

/** The MP3 files to make: one per chapter if asked, with long stretches divided. */
export function planParts(title: string, book: Book, from: number, to: number, byChapter: boolean): Part[] {
  const base = fileSafe(title.replace(/\.mp3$/i, '')) || 'audiobook'
  const starts = byChapter
    ? [from, ...book.chapters.map((c) => c.start).filter((s) => s > from && s <= to)]
    : [from]
  const sections = starts.map((start, i) => {
    const end = i + 1 < starts.length ? starts[i + 1] : to + 1
    const chapter = [...book.chapters].reverse().find((c) => c.start <= start)
    return {
      label: byChapter ? `${String(i + 1).padStart(2, '0')} ${chapter?.title ?? 'Opening'}` : '',
      // A PDF page often ends mid-sentence, so pages are not treated as paragraphs.
      text: book.units.slice(start, end).join(book.unit === 'page' ? ' ' : '\n').trim(),
    }
  })

  return sections.flatMap(({ label, text }) => {
    const pieces = chunkText(text, MAX_PART_CHARS)
    return pieces.map((piece, i) => ({
      name:
        [base, fileSafe(label), pieces.length > 1 ? `part ${String(i + 1).padStart(2, '0')}` : '']
          .filter(Boolean)
          .join(' - ') + '.mp3',
      text: piece,
    }))
  })
}
