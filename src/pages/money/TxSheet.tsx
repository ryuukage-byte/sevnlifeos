import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Receipt, Transaction } from '@/lib/types'
import { table } from '@/lib/db'
import { money } from '@/lib/domains'
import { parseAmount } from '@/lib/finance'
import { deleteTx, pairOf, setVerification, type ItemDraft } from '@/lib/finance/store'
import { Btn, Field, OriginText, Sheet, useToast } from '@/ui'
import type { MoneyData } from './bits'
import { DoubleAsk, ItemsEditor, startValue, TxFields, useSave, type FormValue } from './TxForm'

export type TxTarget = { tx?: Transaction; kind?: Transaction['kind'] }
export const APP_NAME = { lifeos: 'Life OS', journal: 'Jurnal', sevnquest: 'SevnQuest', sevntracker: 'SevnTracker', sevnlifeos: 'SevnLife OS lama' } as const

export function TxSheet({ target: { tx, kind }, m, onClose }: { target: TxTarget; m: MoneyData; onClose: () => void }) {
  const toast = useToast()
  const [v, setV] = useState<FormValue>(() => startValue(m, kind, tx))
  const [items, setItems] = useState<ItemDraft[]>(() => (tx ? m.items.filter((i) => i.transaction_id === tx.id).map(({ id, name, amount, qty, name_source }) => ({ id, name, amount, qty, name_source })) : []))
  const [more, setMore] = useState(!!tx)
  const receipt = useLiveQuery(async () => (tx?.receipt_id ? await table('receipts').get(tx.receipt_id) : undefined), [tx?.receipt_id])
  const pair = useLiveQuery(async () => (tx ? await pairOf(tx) : undefined), [tx?.id])
  const pending = tx?.verification === 'pending'
  const s = useSave(m, (t) => {
    toast(pending ? `${money(t.amount, t.currency)} disahkan` : tx ? 'Perubahan disimpan' : `${t.merchant || t.category} ${money(t.amount, t.currency)} tercatat`, tx ? undefined : () => void deleteTx(t))
    onClose()
  })
  const from = { origin: tx?.origin ?? 'user' as const, receipt_id: tx?.receipt_id ?? null, source_app: tx?.source_app ?? 'lifeos' as const }
  const set = (p: Partial<FormValue>) => setV((o) => ({ ...o, ...p }))
  return (
    <Sheet open onClose={onClose} title={s.like.length ? 'Sudah pernah dicatat?' : pending ? 'Periksa, lalu sahkan' : tx ? 'Ubah catatan' : 'Catat uang'}>
      {s.like.length ? <DoubleAsk like={s.like} busy={s.busy} onForce={() => void s.save(v, items, from, { id: tx?.id, force: true })} onCancel={tx ? s.clear : onClose} /> :
        <form onSubmit={(e) => { e.preventDefault(); const amount = tx && parseAmount(v.amount, v.currency); void s.save(v, items, from, { id: tx?.id, force: !!tx && !pending && amount === tx.amount && v.date === tx.date }) }}>
          {tx && <p className="mb-3"><OriginText o={tx.origin} v={tx.verification} />{tx.source_app !== 'lifeos' && <span className="text-[13px] text-ink2">, dari {APP_NAME[tx.source_app]}</span>}{pair && <span className="block text-[14px]">Berpasangan dengan {money(pair.amount, pair.currency)} di rekening {m.accounts.find((a) => a.id === (pair.account_id ?? pair.to_account_id))?.name}. Kalau dihapus, keduanya ikut.</span>}</p>}
          <TxFields v={v} set={set} m={m} editing={!!tx} />
          {more ? <><Field label="Catatan" value={v.note} onChange={(e) => set({ note: e.target.value })} />{v.kind !== 'transfer' && <ItemsEditor items={items} set={setItems} total={parseAmount(v.amount, v.currency)} currency={v.currency} />}</>
            : <div className="mb-3"><Btn tone="text" onClick={() => setMore(true)}>Tambah catatan atau rincian</Btn></div>}
          {receipt && <div className="mb-4"><Photo r={receipt} /></div>}
          {s.error && <p role="alert" className="mb-3 font-bold">{s.error}</p>}
          <div className="flex flex-wrap justify-between gap-3">
            <Btn type="submit" disabled={s.busy}>{pending ? 'Sahkan' : tx ? 'Simpan perubahan' : 'Catat'}</Btn>
            {tx && (pending ? <Btn tone="text" onClick={async () => { const undo = await setVerification([tx], 'rejected'); toast('Usulan ditolak', () => void undo()); onClose() }}>Bukan, tolak</Btn>
              : <Btn tone="text" className="text-hanko" onClick={async () => { const undo = await deleteTx(tx); toast(`${tx.merchant || tx.category} dihapus`, () => void undo()); onClose() }}>Hapus</Btn>)}
          </div>
        </form>}
    </Sheet>
  )
}
/** Foto struk dari perangkat ini. Di perangkat lain blob-nya belum tentu ada. */
export function Photo({ r }: { r: Receipt }) {
  const [url, setUrl] = useState('')
  useEffect(() => { if (!(r.blob instanceof Blob)) return; const u = URL.createObjectURL(r.blob); setUrl(u); return () => URL.revokeObjectURL(u) }, [r.blob])
  return url ? <a href={url} target="_blank" rel="noreferrer" className="block"><img src={url} alt={`Struk ${r.merchant}`} className="max-h-56 w-full bg-pale object-contain" /><span className="text-[13px] text-ink2 underline">Buka ukuran penuh</span></a> : <p className="text-[14px] text-ink2">Foto struk ini tersimpan di perangkat lain.</p>
}
