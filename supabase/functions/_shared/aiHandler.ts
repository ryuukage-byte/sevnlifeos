import { AI_TASKS, aiRequest, type AiOut, type AiRequest, type AiTask } from './aiSchemas.ts'
import { repairPrompt, systemPrompt, userPrompt } from './aiPrompts.ts'
import { makeProvider, type AiProvider } from './aiProviders.ts'
import { cors, HttpError, json } from './http.ts'

export interface Deps { env: (k: string) => string | undefined; fetch: typeof fetch }
const MAX_BODY = 9_000_000
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

function projectKey(env: Deps['env']) {
  try { const k = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') ?? '{}').default; if (k) return k as string } catch { /* format lama */ }
  return env('SUPABASE_ANON_KEY') ?? ''
}
/** Panggil Supabase sebagai pengguna itu sendiri; service role tidak pernah dipakai. */
function asUser(req: Request, { env, fetch }: Deps) {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) throw new HttpError(401, 'no_token', 'Masuk dulu untuk memakai AI.')
  const call = (path: string, body?: unknown) => fetch(`${env('SUPABASE_URL')}${path}`, {
    method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${token}`, apikey: projectKey(env), 'Content-Type': 'application/json' },
  })
  return {
    async verify() {
      const res = await call('/auth/v1/user')
      const user = res.ok ? await res.json() : null
      if (!user?.id) throw new HttpError(401, 'bad_token', 'Sesi habis. Masuk lagi.')
    },
    async takeQuota() {
      const limit = Number(env('AI_DAILY_LIMIT') ?? 50)
      const res = await call('/rest/v1/rpc/ai_consume_quota', { daily_limit: Number.isInteger(limit) ? limit : 50 })
      if (!res.ok) throw new HttpError(503, 'quota_unavailable', 'Jatah AI tidak bisa diperiksa. Coba lagi nanti.')
      if ((await res.json()) !== true) throw new HttpError(429, 'quota', 'Jatah AI hari ini habis. Coba lagi besok.')
    },
  }
}

async function readRequest(req: Request): Promise<AiRequest> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw new HttpError(413, 'too_large', 'Berkas terlalu besar.')
  const raw = await req.text()
  if (raw.length > MAX_BODY) throw new HttpError(413, 'too_large', 'Berkas terlalu besar.')
  let body: unknown
  try { body = JSON.parse(raw) } catch { throw new HttpError(400, 'bad_json', 'Permintaan tidak terbaca.') }
  const r = aiRequest.safeParse(body)
  if (!r.success) throw new HttpError(400, 'bad_request', 'Permintaan tidak sesuai bentuk.')
  if (r.data.task === 'receipt') {
    if (!r.data.image_base64) throw new HttpError(400, 'no_image', 'Foto struk belum ada.')
    if (!IMAGE_TYPES.includes(r.data.mime ?? '')) throw new HttpError(400, 'bad_mime', 'Pakai foto JPEG, PNG, atau WebP.')
  } else if (!r.data.text?.trim()) throw new HttpError(400, 'no_text', 'Teksnya kosong.')
  return r.data
}

function parse<K extends AiTask>(task: K, raw: string): { ok: AiOut<K> } | { issues: string } {
  let value: unknown
  try { value = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { return { issues: 'bukan JSON' } }
  const r = AI_TASKS[task].safeParse(value)
  if (r.success) return { ok: r.data as AiOut<K> }
  return { issues: r.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.code}`).join('; ') }
}
/** Pagar terakhir: aturan kejujuran ditegakkan kode, bukan hanya prompt. */
export function enforce<K extends AiTask>(task: K, out: AiOut<K>, text: string): AiOut<K> {
  if (task === 'extract') {
    const o = out as AiOut<'extract'>
    return { insights: o.insights.filter((i) => i.evidence.trim() && text.includes(i.evidence)) } as AiOut<K>
  }
  if (task === 'receipt' && (out as AiOut<'receipt'>).total_only) return { ...out, items: [] }
  return out
}
async function runTask(ai: AiProvider, req: AiRequest) {
  const text = req.text ?? '', system = systemPrompt(req.task), user = userPrompt(req.task, text)
  const image = req.task === 'receipt' ? { base64: req.image_base64!, mime: req.mime! } : undefined
  let r = parse(req.task, await ai.complete({ system, user, image }))
  if ('issues' in r) r = parse(req.task, await ai.complete({ system, user: user + repairPrompt(r.issues), image }))
  if ('issues' in r) throw new HttpError(502, 'bad_output', 'Jawaban AI tidak bisa dipakai. Coba lagi atau isi sendiri.')
  return enforce(req.task, r.ok, text)
}

export async function handleAi(req: Request, deps: Deps): Promise<Response> {
  const headers = cors(req, deps.env('ALLOWED_ORIGIN'))
  if (!headers) return json({ error: 'origin', message: 'Asal permintaan tidak diizinkan.' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'method', 'Hanya POST.')
    const user = asUser(req, deps)
    await user.verify()
    const body = await readRequest(req)
    const ai = makeProvider(deps.env, deps.fetch)
    await user.takeQuota()
    return json(await runTask(ai, body), 200, headers)
  } catch (e) {
    const err = e instanceof HttpError ? e : new HttpError(500, 'internal', 'Ada yang salah di server.')
    console.error('ai', err.status, err.code) // jangan pernah mencatat isi permintaan atau pesan asli
    return json({ error: err.code, message: err.message }, err.status, headers)
  }
}
