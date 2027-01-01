/** Kesalahan yang aman ditampilkan ke pengguna. `code` masuk log; isi catatan tidak pernah. */
export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}
const HEADERS = 'authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage'

/** Header CORS untuk asal yang terdaftar di ALLOWED_ORIGIN (pisahkan dengan koma). null = asal ditolak. */
export function cors(req: Request, allowed: string | undefined): Record<string, string> | null {
  const origin = req.headers.get('origin')
  if (!origin) return {} // bukan browser; tetap wajib JWT
  const list = (allowed ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean)
  if (!list.includes(origin)) return null
  return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': HEADERS, 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' }
}
export const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } })
