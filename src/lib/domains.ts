import type { DomainId, InsightKind } from './types'
/** Tiap ranah punya pewarna alami dan motif tenunnya sendiri (lihat styles/cloth.css). */
export const DOMAINS: { id: DomainId; label: string; dye: string; motif: string }[] = [
  { id: 'deen', label: 'Ibadah', dye: 'ai, indigo tua', motif: 'asanoha' },
  { id: 'health', label: 'Kesehatan', dye: 'yomogi, hijau daun', motif: 'kikkō' },
  { id: 'knowledge', label: 'Ilmu', dye: 'asagi, biru kehijauan', motif: 'yagasuri' },
  { id: 'career', label: 'Karier', dye: 'dobunezumi, abu ungu', motif: 'sendai-jima' },
  { id: 'creation', label: 'Karya', dye: 'kihada, kuning tua', motif: 'shippō' },
  { id: 'finance', label: 'Keuangan', dye: 'kakishibu, cokelat kesemek', motif: 'ichimatsu' },
  { id: 'social', label: 'Relasi', dye: 'suō, merah ungu', motif: 'seigaiha' },
]
export const DOMAIN_IDS = DOMAINS.map((d) => d.id)
export const domain = (id: DomainId) => DOMAINS.find((d) => d.id === id)!
export const INSIGHTS: Record<InsightKind, { label: string; domain: DomainId }> = {
  experience: { label: 'Pengalaman', domain: 'social' }, work: { label: 'Kerja', domain: 'career' },
  nutrition: { label: 'Makan', domain: 'health' }, activity: { label: 'Gerak badan', domain: 'health' },
  learning: { label: 'Belajar', domain: 'knowledge' }, finance: { label: 'Uang', domain: 'finance' },
  social: { label: 'Bertemu orang', domain: 'social' }, spiritual: { label: 'Ibadah', domain: 'deen' },
  reflection: { label: 'Renungan', domain: 'creation' }, sleep: { label: 'Tidur', domain: 'health' },
}
export const CATEGORIES = ['Makan', 'Transport', 'Belanja', 'Tagihan', 'Kesehatan', 'Hiburan', 'Keluarga', 'Belajar', 'Lainnya'] as const
export const INCOME_CATEGORIES = ['Gaji', 'Usaha', 'Hadiah', 'Lainnya'] as const
const LOCALE = { JPY: 'ja-JP', IDR: 'id-ID', USD: 'en-US' } as const
export const money = (n: number, c: 'JPY' | 'IDR' | 'USD') =>
  new Intl.NumberFormat(LOCALE[c], { style: 'currency', currency: c, maximumFractionDigits: c === 'USD' ? 2 : 0 }).format(n).replace('￥', '¥')
