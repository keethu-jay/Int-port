export interface Tool {
  id: string
  title: string
  description: string
  features: string[]
  tech: string[]
  /** Opened with a full page load, so the tool gets its own response headers. */
  url: string
  credit?: string
}

export const TOOLS: Tool[] = [
  {
    id: 'book-to-audiobook',
    title: 'Book to Audiobook',
    description:
      'Turn PDFs, EPUBs or pasted text into MP3 audiobooks for free, right in your desktop browser.',
    features: [
      'Built-in voices, or clone your own',
      'Nothing is uploaded: it runs on your computer',
      'Keeps working while you use other tabs',
    ],
    tech: ['Pocket TTS', 'ONNX Runtime Web', 'Web Workers'],
    url: '/published/audiobook',
    credit: 'Inspired by mostlyvirtual/book-to-audiobook',
  },
]
