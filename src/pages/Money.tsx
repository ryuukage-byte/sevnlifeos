import { useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Btn, Page } from '@/ui'
import { SubNav, useMoney } from './money/bits'
import { Ledger } from './money/Ledger'
import { MonthReport } from './money/MonthReport'
import { Budgets } from './money/Budgets'
import { Accounts } from './money/Accounts'
import { Doubles } from './money/Doubles'
import { TxSheet, type TxTarget } from './money/TxSheet'
import { ReceiptSheet } from './money/ReceiptSheet'

export default function Money() {
  const m = useMoney()
  const [tx, setTx] = useState<TxTarget | null>(null)
  const [receipt, setReceipt] = useState<string | null>(null)
  if (!m) return null
  return (
    <Page title="Uang" aside={<Btn onClick={() => setTx({ kind: 'expense' })}>Catat</Btn>}>
      <SubNav label="Bagian uang" items={[['/uang', 'Catatan'], ['/uang/laporan', 'Laporan'], ['/uang/anggaran', 'Anggaran'], ['/uang/rekening', 'Rekening']]} />
      <Routes>
        <Route index element={<Ledger m={m} onOpen={(t) => setTx({ tx: t })} onReceipt={setReceipt} />} />
        <Route path="laporan" element={<MonthReport m={m} />} />
        <Route path="anggaran" element={<Budgets m={m} />} />
        <Route path="rekening" element={<Accounts m={m} onTransfer={() => setTx({ kind: 'transfer' })} />} />
        <Route path="dobel" element={<Doubles m={m} onOpen={(t) => setTx({ tx: t })} />} />
        <Route path="*" element={<Ledger m={m} onOpen={(t) => setTx({ tx: t })} onReceipt={setReceipt} />} />
      </Routes>
      {tx && <TxSheet key={tx.tx?.id ?? 'baru'} target={tx} m={m} onClose={() => setTx(null)} />}
      {receipt && <ReceiptSheet key={receipt} id={receipt} m={m} onClose={() => setReceipt(null)} />}
    </Page>
  )
}
