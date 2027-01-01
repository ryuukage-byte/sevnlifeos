import type { StitchResult } from '@/lib/scheduler'

/** Hasil menyusun jadwal: apa yang masuk, apa yang tidak muat, dan peringatannya. */
export function StitchReport({ r }: { r: StitchResult }) {
  return <div className="mb-8 border-l-4 border-ink pl-4" role="status">
    <p className="font-bold">{r.added ? `${r.added} kegiatan dijahit.` : 'Tidak ada yang perlu ditambahkan.'}</p>
    {r.unplaced.length > 0 && <><p className="mt-2">Tidak muat:</p><ul className="text-[14px]">{r.unplaced.map((u) => <li key={u} className="py-0.5">{u}</li>)}</ul></>}
    {r.warnings.length > 0 && <><p className="mt-2">Perlu kamu tahu:</p><ul className="text-[14px]">{r.warnings.map((u) => <li key={u} className="py-0.5">{u}</li>)}</ul></>}
  </div>
}
