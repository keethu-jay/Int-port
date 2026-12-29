// Cloned voices, kept in this browser only.

export interface SavedVoice {
  id: string
  name: string
  voice: Float32Array
}

function withStore<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('audiobook-voices', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('voices', { keyPath: 'id' })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('voices', mode)
      const request = action(tx.objectStore('voices'))
      tx.oncomplete = () => {
        db.close()
        resolve(request.result)
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}

export const listVoices = () => withStore<SavedVoice[]>('readonly', (s) => s.getAll())
export const saveVoice = (voice: SavedVoice) => withStore('readwrite', (s) => s.put(voice))
export const deleteVoice = (id: string) => withStore('readwrite', (s) => s.delete(id))

/** Any audio the browser can read, as 24 kHz mono, which is what the model expects. */
export async function decodeAudio(blob: Blob): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 1, 24000)
  const buffer = await context.decodeAudioData(await blob.arrayBuffer())
  const mono = new Float32Array(buffer.length)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c)
    for (let i = 0; i < data.length; i++) mono[i] += data[i] / buffer.numberOfChannels
  }
  if (mono.length < 24000 * 2) throw new Error('That recording is too short. Use 5 to 20 seconds of speech.')
  return mono
}
