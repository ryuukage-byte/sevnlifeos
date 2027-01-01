import { db } from '../db'
/** Draf disimpan di perangkat: teks di localStorage (langsung), berkas di IndexedDB. */
export interface Draft { id: string; text: string; tags: string; date: string; time: string; voice: boolean; receipt: boolean }
export interface DraftFile { id: string; name: string; blob: Blob }
const KEY = 'sevlife:draf-jurnal'
export function loadDraft(): Draft | null { try { const d = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return d && typeof d.text === 'string' && typeof d.id === 'string' ? d : null } catch { return null } }
/** false = penyimpanan penuh atau diblokir; pemanggil wajib memberi tahu. */
export function saveDraft(d: Draft): boolean { try { localStorage.setItem(KEY, JSON.stringify(d)); return true } catch { return false } }
export async function clearDraft() { try { localStorage.removeItem(KEY) } catch { /* tidak apa-apa */ } await db.meta.delete(KEY).catch(() => {}) }
export const loadFiles = async (): Promise<DraftFile[]> => { try { return ((await db.meta.get(KEY))?.value as DraftFile[]) ?? [] } catch { return [] } }
export const saveFiles = async (f: DraftFile[]) => { try { if (f.length) await db.meta.put({ key: KEY, value: f }); else await db.meta.delete(KEY); return true } catch { return false } }

/** Foto besar dikecilkan (sisi terpanjang 1.600 piksel). Bila peramban tidak bisa membacanya, berkas asli dipakai. */
export async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif|avif)/.test(file.type) || file.size < 400_000) return file
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close()
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.82))
    return out && out.size < file.size ? out : file
  } catch { return file }
}
export const sizeText = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} kB` : `${(n / 1e6).toFixed(1).replace('.', ',')} MB`)
