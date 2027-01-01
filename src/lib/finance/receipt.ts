export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))
/** Kecilkan foto struk sebelum dikirim untuk dibaca. Foto aslinya tetap tersimpan utuh. */
export async function toJpeg(blob: Blob, max = 1600): Promise<{ image_base64: string; mime: string }> {
  const img = await createImageBitmap(blob), k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); img.close()
  return { image_base64: c.toDataURL('image/jpeg', 0.85).split(',')[1], mime: 'image/jpeg' }
}
