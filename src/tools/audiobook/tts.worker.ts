// Speech generation and MP3 encoding, off the main thread so the page stays responsive.
// The speech model is Kyutai's Pocket TTS, run through the pocket-tts-onnx package
// (https://github.com/thewh1teagle/pocket-tts-onnx), which is used unmodified.
import { load, type Pipeline } from 'pocket-tts-onnx'
import { env } from 'onnxruntime-web/wasm'
import runtimeScript from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import runtimeBinary from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { Mp3Encoder } from '@breezystack/lamejs'
import { chunkText } from './book'

// Load the engine from its own files. Left bundled into this worker, its extra
// threads never start in the built site and speech generation hangs.
env.wasm.wasmPaths = { mjs: runtimeScript, wasm: runtimeBinary }

// Pinned to one revision so the model cannot change underneath the site.
const MODELS_URL =
  'https://huggingface.co/thewh1teagle/pocket-tts-onnx/resolve/110f5251188e9407b4f724acdd8b0dfd0b20692a/en/'

export type WorkerRequest =
  | { type: 'load' }
  | { type: 'clone'; samples: Float32Array }
  | { type: 'run'; voice: string | Float32Array; temperature: number; parts: { name: string; text: string }[] }

export type WorkerResponse =
  | { type: 'download'; label: string; fraction: number }
  | { type: 'ready' }
  | { type: 'cloned'; voice: Float32Array }
  | { type: 'progress'; done: number; total: number }
  | { type: 'part'; name: string; blob: Blob; seconds: number }
  | { type: 'done' }
  | { type: 'error'; message: string }

const scope = self as unknown as {
  postMessage(message: WorkerResponse): void
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
}

let pipeline: Pipeline | null = null

async function getPipeline(): Promise<Pipeline> {
  pipeline ??= await load({
    modelsUrl: MODELS_URL,
    onProgress: (_stage, p) => {
      if (!p.cached && p.total) {
        scope.postMessage({ type: 'download', label: 'Downloading voice model', fraction: p.loaded / p.total })
      }
    },
  })
  return pipeline
}

/** One volume for the whole file, so quiet cloned voices are not lost. */
function encodeMp3(frames: Float32Array[], sampleRate: number): Blob {
  let peak = 0
  let sum = 0
  let count = 0
  for (const frame of frames) {
    for (const v of frame) {
      peak = Math.max(peak, Math.abs(v))
      sum += v * v
    }
    count += frame.length
  }
  const rms = Math.sqrt(sum / Math.max(count, 1))
  const gain = rms > 0 ? Math.min(0.126 / rms, 0.89 / peak, 4) : 1

  const encoder = new Mp3Encoder(1, sampleRate, 96)
  const chunks: BlobPart[] = []
  for (const frame of frames) {
    const pcm = new Int16Array(frame.length)
    for (let i = 0; i < frame.length; i++) {
      pcm[i] = Math.max(-1, Math.min(1, frame[i] * gain)) * 32767
    }
    const out = encoder.encodeBuffer(pcm)
    if (out.length) chunks.push(new Uint8Array(out))
  }
  chunks.push(new Uint8Array(encoder.flush()))
  return new Blob(chunks, { type: 'audio/mpeg' })
}

async function run({ voice, temperature, parts }: Extract<WorkerRequest, { type: 'run' }>) {
  const tts = await getPipeline()
  const total = parts.reduce((n, p) => n + p.text.length, 0)
  let done = 0
  scope.postMessage({ type: 'progress', done, total })

  for (const part of parts) {
    const frames: Float32Array[] = []
    let samples = 0
    for (const paragraph of part.text.split('\n')) {
      const chunks = chunkText(paragraph, 250)
      for (const [i, chunk] of chunks.entries()) {
        for await (const frame of tts.stream(chunk, { voice, temperature, decodeSteps: 2 })) {
          frames.push(frame)
          samples += frame.length
        }
        // A longer breath between paragraphs than between sentences.
        const pause = new Float32Array(Math.round(tts.sampleRate * (i === chunks.length - 1 ? 0.6 : 0.25)))
        frames.push(pause)
        samples += pause.length
        done += chunk.length
        scope.postMessage({ type: 'progress', done: Math.min(done, total), total })
      }
    }
    scope.postMessage({
      type: 'part',
      name: part.name,
      blob: encodeMp3(frames, tts.sampleRate),
      seconds: samples / tts.sampleRate,
    })
  }
  scope.postMessage({ type: 'done' })
}

scope.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      await getPipeline()
      scope.postMessage({ type: 'ready' })
    } else if (data.type === 'clone') {
      const tts = await getPipeline()
      const voice = await tts.clone(data.samples, {
        onProgress: (_stage, p) => {
          if (!p.cached && p.total) {
            scope.postMessage({ type: 'download', label: 'Downloading voice cloner', fraction: p.loaded / p.total })
          }
        },
      })
      scope.postMessage({ type: 'cloned', voice: voice.slice() })
    } else {
      await run(data)
    }
  } catch (cause) {
    scope.postMessage({ type: 'error', message: cause instanceof Error ? cause.message : String(cause) })
  }
}
