// Bandingkan src/lib/types.ts + TABLES di src/lib/db.ts dengan kolom database. Dipanggil run.sh.
// stdin: JSON [{ tbl, col, type, nullable, check }]
import { readFileSync } from 'node:fs'
const root = new URL('../../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
const types = strip(read('src/lib/types.ts')), dbts = strip(read('src/lib/db.ts'))
const errors = []

const aliases = Object.fromEntries([...types.matchAll(/export type (\w+) = ([^\n]+)/g)].map((m) => [m[1], m[2].trim()]))
/** Pecah badan interface pada ';' atau baris baru, tanpa memotong isi { }. */
function fields(body) {
  const out = []; let depth = 0, cur = ''
  for (const c of body) {
    if (c === '{' || c === '<') depth++; if (c === '}' || c === '>') depth--
    if (!depth && (c === ';' || c === '\n')) { if (cur.trim()) out.push(cur.trim()); cur = '' } else cur += c
  }
  if (cur.trim()) out.push(cur.trim())
  return out.map((f) => { const m = f.match(/^(\w+)(\??):\s*([\s\S]+)$/); if (!m) throw new Error(`Tidak terbaca: ${f}`); return [m[1], m[3]] })
}
const ifaces = {}
for (const m of types.matchAll(/export interface (\w+)(?: extends ([\w, ]+))? \{/g)) {
  let i = m.index + m[0].length, depth = 1; const from = i
  while (depth) { if (types[i] === '{') depth++; if (types[i] === '}') depth--; i++ }
  ifaces[m[1]] = { parents: (m[2] ?? '').split(',').map((s) => s.trim()).filter(Boolean), own: fields(types.slice(from, i - 1)) }
}
const all = (n) => { const d = ifaces[n]; if (!d) throw new Error(`Interface ${n} tidak ada`); return [...d.parents.flatMap(all), ...d.own] }

const block = (re) => dbts.match(re)[1]
const tables = Object.fromEntries([...block(/TABLES = \{([\s\S]*?)\} as const/).matchAll(/(\w+): '([\w.]+)'/g)].map((m) => [m[1], m[2]]))
const rows = Object.fromEntries([...block(/interface Rows \{([\s\S]*?)\n\}/).matchAll(/(\w+): T\.(\w+)/g)].map((m) => [m[1], m[2]]))

const cols = JSON.parse(readFileSync(0, 'utf8')), byTable = Map.groupBy(cols, (c) => c.tbl)
const SERVER_ONLY = new Set(['user_id', 'synced_at']), EXTRA_TABLES = new Set(['integration.ai_usage'])
const literals = (s) => [...s.matchAll(/'([^']*)'/g)].map((m) => m[1]).sort().join('|')

function expected(name, ts) {
  const t = aliases[ts] ?? ts
  if (name === 'id') return ['uuid']
  if (t === 'string') return name === 'date' || name.endsWith('_date') ? ['date'] : name.endsWith('_at') ? ['timestamp with time zone'] : name.endsWith('_id') ? ['uuid', 'text'] : ['text']
  if (/^'/.test(t)) return ['text']
  if (t === 'number' || /^\d/.test(t)) return ['smallint', 'integer', 'bigint', 'numeric', 'double precision']
  if (t === 'boolean') return ['boolean']
  if (t === 'string[]') return ['text[]']
  if (t === 'number[]') return ['integer[]']
  return ['jsonb']
}
let n = 0
for (const [local, remote] of Object.entries(tables)) {
  const have = new Map((byTable.get(remote) ?? []).map((c) => [c.col, c]))
  if (!have.size) { errors.push(`${remote}: tabel tidak ada`); continue }
  const want = new Map(all(rows[local]))
  want.delete('blob')
  if (local === 'settings') want.delete('id')
  for (const [name, raw] of want) {
    n++
    const c = have.get(name), nullable = / \| null$/.test(raw), ts = raw.replace(/ \| null$/, '').trim(), where = `${remote}.${name}`
    if (!c) { errors.push(`${where}: kolom tidak ada di database`); continue }
    if (!expected(name, ts).includes(c.type)) errors.push(`${where}: ${raw} tidak cocok dengan ${c.type}`)
    if (c.nullable !== nullable && c.type !== 'jsonb') errors.push(`${where}: nullable ${c.nullable}, di types.ts ${nullable}`)
    const t = aliases[ts] ?? ts
    if (/^'/.test(t) && literals(t) !== literals(c.check ?? '')) errors.push(`${where}: nilai CHECK (${literals(c.check ?? '')}) beda dengan types.ts (${literals(t)})`)
  }
  for (const name of have.keys()) if (!want.has(name) && !SERVER_ONLY.has(name)) errors.push(`${remote}.${name}: kolom tidak ada di types.ts`)
  for (const name of SERVER_ONLY) if (!have.has(name)) errors.push(`${remote}.${name}: kolom server tidak ada`)
}
const known = new Set([...Object.values(tables), ...EXTRA_TABLES])
for (const t of byTable.keys()) if (!known.has(t)) errors.push(`${t}: tabel tidak terdaftar di TABLES`)
if (errors.length) { console.error(errors.map((e) => `GAGAL: ${e}`).join('\n')); process.exit(1) }
console.log(`ok: ${Object.keys(tables).length} tabel, ${n} kolom cocok dengan types.ts`)
