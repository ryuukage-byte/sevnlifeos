import type { ScheduleBlock } from '@/lib/types'
import type { Prayer } from '@/lib/prayer'
import { DAY, dur, hm } from '@/lib/dates'

export const STATUS_LABEL = { planned: 'Direncanakan', done: 'Dijalani', missed: 'Terlewat', moved: 'Dipindah', unplanned: 'Di luar rencana' } as const
const PX = 1.05 // piksel per menit

/** Blok hari ini + ekor blok kemarin yang melewati tengah malam, dipotong ke 0–1440. */
export function clipToDay(blocks: ScheduleBlock[], yesterday: ScheduleBlock[] = []) {
  return [
    ...yesterday.filter((b) => b.end_min > DAY).map((b) => ({ b, from: Math.max(0, b.start_min - DAY), to: Math.min(DAY, b.end_min - DAY) })),
    ...blocks.map((b) => ({ b, from: Math.max(0, b.start_min), to: Math.min(DAY, b.end_min) })),
  ].filter((x) => x.to > x.from).sort((a, z) => a.from - z.from || z.to - a.to)
}

/** Kain satu hari penuh: 24 jam dari atas ke bawah. Ketuk blok untuk membukanya. */
export function DayCloth({ blocks, yesterday, prayers, now, startMin = 0, soaking, onPick, onPickPrayer, onEmpty }: {
  blocks: ScheduleBlock[]; yesterday?: ScheduleBlock[]; prayers: Prayer[]
  /** menit sekarang; undefined bila bukan hari ini */ now?: number
  /** sembunyikan bagian hari sebelum menit ini */ startMin?: number
  soaking?: string | null
  onPick: (b: ScheduleBlock) => void; onPickPrayer?: (p: Prayer) => void; onEmpty?: (min: number) => void
}) {
  const items = clipToDay(blocks, yesterday)
  return (
    <div style={{ height: (DAY - startMin) * PX + 10, clipPath: 'inset(-9px -16px -4px -16px)' }}>
    <div className="relative ml-12 mr-3" style={{ height: DAY * PX, top: -startMin * PX }}>
      <div className="bolt absolute inset-0" onClick={(e) => {
        const min = Math.round((e.clientY - e.currentTarget.getBoundingClientRect().top) / PX / 15) * 15
        onEmpty?.(Math.min(min, DAY - 15))
      }} />
      {Array.from({ length: 9 }, (_, i) => i * 180).map((m) => (
        <span key={m} className="absolute -left-12 w-10 -translate-y-1/2 text-right text-[13px] text-ink2" style={{ top: m * PX }}>{m === DAY ? '24.00' : hm(m)}</span>
      ))}
      {items.map(({ b, from, to }) => {
        const h = (to - from) * PX
        const overlap = items.some((o) => o.b !== b && o.from < to && o.to > from && o.to - o.from > to - from)
        const patch = b.status === 'unplanned'
        return (
          <button key={b.id} onClick={() => onPick(b)} className={`cl absolute overflow-hidden text-left ${h < 26 ? 'cl-sm' : ''} ${soaking === b.id ? 'soak' : ''}`}
            data-domain={b.domain} data-status={b.status} data-kind={b.kind}
            aria-label={`${b.title}, ${hm(b.start_min)} sampai ${hm(b.end_min)}, ${STATUS_LABEL[b.status]}`}
            style={{ top: from * PX, height: Math.max(h - 1, 12), left: overlap ? '38%' : 0, right: patch ? -10 : 0, zIndex: overlap || patch ? 2 : 1, rotate: patch ? '-0.6deg' : undefined }}>
            <span className={`absolute left-3 right-3 flex items-baseline gap-2 ${h < 34 ? 'top-1/2 -translate-y-1/2' : 'top-2.5'}`}>
              {h >= 15 && <span className={`truncate font-bold ${h < 24 ? 'text-[12px] leading-none' : 'text-[15px] leading-tight'} ${b.status === 'moved' ? 'line-through' : ''}`}>{b.title}</span>}
              {h >= 24 && <span className="ml-auto shrink-0 text-[13px] leading-tight opacity-90">{hm(b.start_min)}</span>}
            </span>
            {h >= 70 && <span className="absolute left-3 top-8 text-[13px] opacity-90">{dur(b.end_min - b.start_min)}</span>}
          </button>
        )
      })}
      {/* Waktu salat: lipatan kain yang memotong seluruh lebar */}
      {prayers.filter((p) => !blocks.some((b) => b.kind === 'prayer' && b.title === p.name)).map((p) => (
        <button key={p.name} onClick={() => onPickPrayer?.(p)} style={{ top: (p.at_min % DAY) * PX }} className="absolute -left-1 -right-3 z-[3] flex h-7 -translate-y-1/2 items-center">
          <span className="h-0 flex-1 border-t-2 border-dotted border-ai" /><span className="bg-ground px-2 text-[13px] font-bold text-ai">{p.name} {hm(p.at_min)}</span>
        </button>
      ))}
      {now !== undefined && <Needle now={now} />}
      <div className="fringe absolute inset-x-0 top-full" />
    </div>
    </div>
  )
}
/** Jarum: posisi sekarang, menarik benang melintasi kain. */
function Needle({ now }: { now: number }) {
  return (
    <div className="pointer-events-none absolute -left-12 -right-3 z-[4]" style={{ top: now * PX }} role="img" aria-label={`Sekarang ${hm(now)}`}>
      <svg className="absolute -top-2 left-0 h-4 w-full overflow-visible" aria-hidden>
        <line x1="44" x2="100%" y1="8" y2="8" stroke="var(--ink)" strokeWidth="2.5" />
        <line x1="44" x2="100%" y1="8" y2="8" stroke="var(--raw)" strokeWidth="1" strokeDasharray="6 5" />
        <path d="M44 8L18 5.6Q8 5 2 8Q8 11 18 10.4z" transform="matrix(-1 0 0 1 46 0)" fill="var(--ink)" />
      </svg>
    </div>
  )
}

/** Kain satu hari dalam bentuk kecil. Data yang sama, tanpa teks. Dipakai untuk minggu, bulan, dan buku contoh kain. */
export function Swatch({ blocks, yesterday, vertical = true, className = '', label }: { blocks: ScheduleBlock[]; yesterday?: ScheduleBlock[]; vertical?: boolean; className?: string; label?: string }) {
  return (
    <div className={`bolt relative overflow-hidden ${className}`} role="img" aria-label={label ?? 'Kain hari'}>
      {clipToDay(blocks, yesterday).map(({ b, from, to }) => {
        const a = `${(from / DAY) * 100}%`, s = `${((to - from) / DAY) * 100}%`
        return <i key={b.id + from} className="cl cl-sm absolute block" data-domain={b.domain} data-status={b.status} data-kind={b.kind}
          style={vertical ? { top: a, height: s, left: 0, right: 0 } : { left: a, width: s, top: 0, bottom: 0 }} />
      })}
    </div>
  )
}
