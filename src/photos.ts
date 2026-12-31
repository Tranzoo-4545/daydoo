import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type FormPhoto } from './db'
import { supabase } from './session'
import { BUCKET, photoPath } from './sync'

type Kind = 'full' | 'thumb'

function draw(bitmap: ImageBitmap, longest: number) {
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const c = canvas.getContext('2d')!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.imageSmoothingQuality = 'high'
  c.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas
}
async function jpeg(canvas: HTMLCanvasElement, target: number) {
  let blob: Blob | null = null
  for (const q of [0.82, 0.72, 0.62, 0.5]) {
    blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', q))
    if (blob && blob.size <= target) break
  }
  if (!blob) throw new Error('The browser could not shrink this photo')
  return blob
}
/** Shrinks a photo in the browser: about 1600 px and 300 KB, plus a small thumbnail. */
export async function preparePhoto(file: File): Promise<FormPhoto> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const big = draw(bitmap, 1600)
  const [full, thumb] = [await jpeg(big, 320_000), await jpeg(draw(bitmap, 480), 45_000)]
  bitmap.close()
  return { id: crypto.randomUUID(), width: big.width, height: big.height, size: full.size + thumb.size, full, thumb }
}

export function useBlobUrl(blob?: Blob) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) { setUrl(undefined); return }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

// Photos not on this device yet are fetched in small batches with short-lived signed links, then kept.
const wanted = new Map<string, { id: string; kind: Kind }>()
const recent = new Map<string, number>()
let timer: ReturnType<typeof setTimeout> | undefined
function want(id: string, kind: Kind) {
  const key = kind + id
  if (Date.now() - (recent.get(key) ?? 0) < 30_000) return
  recent.set(key, Date.now())
  wanted.set(key, { id, kind })
  timer ??= setTimeout(load, 40)
}
async function load() {
  timer = undefined
  const items = [...wanted.values()].slice(0, 60)
  for (const i of items) wanted.delete(i.kind + i.id)
  if (wanted.size) timer = setTimeout(load, 40)
  const user = localStorage.getItem('user')
  if (!user || !navigator.onLine) return
  const paths = items.map(i => photoPath(user, i.id, i.kind))
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 300)
  await Promise.all((data ?? []).map(async (d, n) => {
    if (!d.signedUrl) return
    try {
      const r = await fetch(d.signedUrl)
      if (!r.ok) return
      const blob = await r.blob()
      const { id, kind } = items[n]
      if (localStorage.getItem('user') !== user) return
      await db.transaction('rw', db.photo_files, async () => {
        const old = await db.photo_files.get(id)
        await db.photo_files.put({ uploaded: 1, ...old, id, [kind]: blob })
      })
    } catch { /* offline: tried again next time it is shown */ }
  }))
}

/** For the export: from this device if possible, otherwise from the server. */
export async function getPhoto(id: string, kind: Kind): Promise<Blob | null> {
  const local = (await db.photo_files.get(id))?.[kind]
  if (local) return local
  const user = localStorage.getItem('user')
  if (!user || !navigator.onLine) return null
  try {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(photoPath(user, id, kind), 300)
    const r = data && (await fetch(data.signedUrl))
    return r?.ok ? await r.blob() : null
  } catch { return null }
}

export function usePhoto(id: string | undefined, kind: Kind) {
  const file = useLiveQuery(async () => (id ? (await db.photo_files.get(id)) ?? null : null), [id])
  const blob = file?.[kind]
  useEffect(() => { if (id && file !== undefined && !blob) want(id, kind) }, [id, kind, file, blob])
  const url = useBlobUrl(blob)
  const fallback = useBlobUrl(kind === 'full' && !blob ? file?.thumb : undefined)
  return url ?? fallback
}
