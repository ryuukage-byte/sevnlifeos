/** Komponen dasar. Baca docs/DESIGN.md sebelum menambah gaya baru. */
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import type { DomainId, Origin, Verification } from '@/lib/types'
import { DOMAINS, domain } from '@/lib/domains'

export function Page({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | SevnSoul` }, [title])
  return <main className="mx-auto w-full max-w-3xl px-4 pb-32 pt-6 md:pb-12"><header className="mb-6 flex items-end justify-between gap-4"><h1>{title}</h1>{aside}</header>{children}</main>
}
/** Bagian halaman. Dipisahkan spasi + satu garis, BUKAN kartu. */
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return <section className="mb-10"><div className="mb-3 flex items-baseline justify-between gap-3 border-b-2 border-ink pb-1.5"><h2>{title}</h2>{aside}</div>{children}</section>
}
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'solid' | 'line' | 'text' | 'danger' }
export function Btn({ tone = 'solid', className = '', ...p }: BtnProps) {
  const t = { solid: 'bg-ink text-ground px-5', line: 'border-2 border-ink px-5', text: 'underline decoration-2 underline-offset-4 px-1', danger: 'border-2 border-hanko text-hanko px-5' }[tone]
  return <button type="button" {...p} className={`min-h-11 text-[15px] font-bold active:translate-y-px ${t} ${className}`} />
}
const inputCls = 'w-full min-h-11 border-0 border-b-2 border-line bg-transparent px-0 py-2 text-base text-ink placeholder:text-ink2 focus:border-ink focus:outline-none'
function Labeled({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return <div className="mb-4 min-w-0"><label htmlFor={id} className="block text-[14px] font-bold text-ink2">{label}</label>{children(id)}{hint && <p className="mt-1 text-[13px] text-ink2">{hint}</p>}</div>
}
export const Field = ({ label, hint, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) => <Labeled label={label} hint={hint}>{(id) => <input id={id} {...p} className={inputCls} />}</Labeled>
export const Area = ({ label, hint, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) => <Labeled label={label} hint={hint}>{(id) => <textarea id={id} rows={3} {...p} className={inputCls} />}</Labeled>
export const Select = ({ label, hint, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string }) => <Labeled label={label} hint={hint}>{(id) => <select id={id} {...p} className={inputCls + ' bg-ground'}>{children}</select>}</Labeled>
export const Toggle = ({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 py-2"><span><span className="block font-medium">{label}</span>{hint && <span className="block text-[13px] text-ink2">{hint}</span>}</span>
    <input type="checkbox" role="switch" className="h-6 w-6 shrink-0 accent-[var(--ai)]" checked={checked} onChange={(e) => onChange(e.target.checked)} /></label>
)
/** Pilihan ranah: potongan kain yang bisa diketuk. */
export function DomainPicker({ value, onChange }: { value: DomainId; onChange: (d: DomainId) => void }) {
  return <fieldset className="mb-4"><legend className="mb-2 text-[14px] font-bold text-ink2">Ranah</legend><div className="grid grid-cols-4 gap-1.5">
    {DOMAINS.map((d) => <button type="button" key={d.id} aria-pressed={value === d.id} onClick={() => onChange(d.id)} data-domain={d.id} data-status={value === d.id ? 'done' : 'planned'} className="cl min-h-12 px-1 text-[13px] font-bold">{d.label}</button>)}
  </div></fieldset>
}
/** Potongan kain kecil penanda ranah. Selalu dampingi dengan teks. */
export const Scrap = ({ d, className = 'h-4 w-6' }: { d: DomainId; className?: string }) => <i className={`cl inline-block shrink-0 align-[-2px] ${className}`} data-domain={d} data-status="done" aria-hidden />
export const DomainTag = ({ d }: { d: DomainId }) => <span className="inline-flex items-center gap-1.5 text-[14px] text-ink2"><Scrap d={d} />{domain(d).label}</span>

const ORIGIN: Record<Origin, string> = { user: 'Tulisanmu', imported: 'Impor', ai: 'Hasil baca', estimate: 'Perkiraan' }
/** Cap hanko = disahkan pengguna. Lingkaran kosong = belum. Merah hanya dipakai di sini dan untuk hapus. */
export function Hanko({ v, onClick, fresh }: { v: Verification; onClick?: () => void; fresh?: boolean }) {
  const ok = v === 'verified'
  const face = <span className={`grid h-8 w-8 -rotate-[7deg] place-items-center rounded-full border-2 font-serif text-[15px] leading-none ${fresh ? 'stamped' : ''} ${ok ? 'border-hanko bg-hanko text-paper' : 'border-dashed border-hanko text-transparent'}`} aria-hidden>済</span>
  const label = ok ? 'Sudah disahkan' : v === 'rejected' ? 'Ditolak' : 'Belum disahkan'
  return onClick ? <button type="button" onClick={onClick} aria-label={ok ? label : 'Sahkan'} className="grid h-11 w-11 shrink-0 place-items-center">{face}</button> : <span role="img" aria-label={label} className="grid h-11 w-11 shrink-0 place-items-center">{face}</span>
}
export const OriginText = ({ o, v }: { o: Origin; v: Verification }) => <span className="text-[13px] text-ink2">{ORIGIN[o]}{v === 'pending' ? ', belum disahkan' : ''}</span>

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="bolt px-5 py-6 outline-2 outline-dashed -outline-offset-8 outline-line"><p className="max-w-[46ch]">{children}</p>{action && <div className="mt-4">{action}</div>}</div>
}
/** Lembar dari bawah (HP) / tengah (desktop). */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close() }, [open])
  return <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }} aria-label={title}
    className="m-0 mt-auto max-h-[88dvh] w-full max-w-none overflow-y-auto bg-ground p-0 text-ink backdrop:bg-[#0a0f1a]/60 md:m-auto md:max-w-lg">
    {open && <div className="px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5"><div className="mb-4 flex items-start justify-between gap-4"><h2 className="text-[1.375rem]">{title}</h2><Btn tone="text" onClick={onClose}>Tutup</Btn></div>{children}</div>}
  </dialog>
}
type ToastFn = (msg: string, undo?: () => void) => void
const ToastCtx = createContext<ToastFn>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastHost({ children }: { children: ReactNode }) {
  const [t, set] = useState<{ msg: string; undo?: () => void } | null>(null)
  const timer = useRef(0)
  const show = useCallback<ToastFn>((msg, undo) => { set({ msg, undo }); clearTimeout(timer.current); timer.current = window.setTimeout(() => set(null), 6000) }, [])
  return <ToastCtx value={show}>{children}<div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 md:bottom-6">{t && <div className="pointer-events-auto flex items-center gap-4 bg-ink px-4 py-2 text-ground">{t.msg}{t.undo && <button className="min-h-11 font-bold underline underline-offset-4" onClick={() => { t.undo!(); set(null) }}>Urungkan</button>}</div>}</div></ToastCtx>
}
