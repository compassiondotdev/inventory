import { api, putFile, type UploadSlot } from './api'

// Photos are shrunk in the browser (and turned upright) and sent straight to S3; the API only hands out upload links.

function toJpeg(bmp: ImageBitmap, maxSide: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale)
  c.height = Math.round(bmp.height * scale)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read the photo.'))), 'image/jpeg', quality))
}

async function prepareImage(file: File) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    return { blob: await toJpeg(bmp, 2560, 0.85), type: 'image/jpeg', thumb: await toJpeg(bmp, 480, 0.8) as Blob | null }
  } catch {
    // a format this browser can't decode (e.g. HEIC on Chrome): upload as is, without thumbnail
    return { blob: file as Blob, type: file.type || 'image/jpeg', thumb: null as Blob | null }
  }
}

export async function uploadPhotos(owner: string, files: File[] | FileList, caption = '') {
  const list = [...files]
  if (!list.length) return 0
  const prepared = await Promise.all(list.map(prepareImage))
  const slots = await api<UploadSlot[]>('POST', '/api/uploads', { owner, types: prepared.map((p) => p.type) })
  await Promise.all(slots.map((s, i) => Promise.all([
    putFile(s.putUrl, prepared[i].blob, s.contentType),
    prepared[i].thumb ? putFile(s.thumbPutUrl, prepared[i].thumb!, 'image/jpeg') : null,
  ])))
  await api('POST', '/api/photos', {
    owner,
    photos: slots.map((s, i) => ({ key: s.key, thumb: prepared[i].thumb ? s.thumb : '', caption })),
  })
  return list.length
}
