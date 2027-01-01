import { HttpError } from './http.ts'

export interface AiCall { system: string; user: string; image?: { base64: string; mime: string } }
/** Satu penyedia AI. Menerima prompt, mengembalikan teks mentah (diharapkan JSON). */
export interface AiProvider { complete(call: AiCall): Promise<string> }
export interface ProviderConfig { model: string; key: string; baseUrl?: string; fetch: typeof fetch }

const MAX_TOKENS = 8192
// Badan error penyedia tidak dibaca: bisa memuat ulang isi catatan.
async function post(c: ProviderConfig, url: string, headers: Record<string, string>, body: unknown) {
  let res: Response
  try {
    res = await c.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) })
  } catch { throw new HttpError(504, 'provider_unreachable', 'Penyedia AI tidak menjawab. Coba lagi nanti.') }
  if (!res.ok) throw new HttpError(502, `provider_${res.status}`, res.status === 429 ? 'Penyedia AI sedang membatasi permintaan. Coba lagi nanti.' : 'Penyedia AI menolak permintaan.')
  try { return await res.json() } catch { throw new HttpError(502, 'provider_bad_body', 'Jawaban penyedia AI tidak terbaca.') }
}

const gemini = (c: ProviderConfig): AiProvider => ({
  async complete({ system, user, image }) {
    const base = c.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta'
    const r = await post(c, `${base}/models/${encodeURIComponent(c.model)}:generateContent`, { 'x-goog-api-key': c.key }, {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [...(image ? [{ inlineData: { mimeType: image.mime, data: image.base64 } }] : []), { text: user }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: MAX_TOKENS },
    })
    return (r.candidates?.[0]?.content?.parts ?? []).filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text ?? '').join('')
  },
})
/** OpenAI dan layanan lain yang memakai bentuk API yang sama (atur AI_BASE_URL). */
const openai = (c: ProviderConfig): AiProvider => ({
  async complete({ system, user, image }) {
    const r = await post(c, `${c.baseUrl ?? 'https://api.openai.com/v1'}/chat/completions`, { Authorization: `Bearer ${c.key}` }, {
      model: c.model, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: image ? [{ type: 'text', text: user }, { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } }] : user }],
    })
    return r.choices?.[0]?.message?.content ?? ''
  },
})
const anthropic = (c: ProviderConfig): AiProvider => ({
  async complete({ system, user, image }) {
    const r = await post(c, `${c.baseUrl ?? 'https://api.anthropic.com/v1'}/messages`, { 'x-api-key': c.key, 'anthropic-version': '2023-06-01' }, {
      model: c.model, max_tokens: MAX_TOKENS, system,
      messages: [{ role: 'user', content: [...(image ? [{ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.base64 } }] : []), { type: 'text', text: user }] }],
    })
    return (r.content ?? []).map((b: { type: string; text?: string }) => (b.type === 'text' ? b.text : '')).join('')
  },
})
const PROVIDERS: Record<string, (c: ProviderConfig) => AiProvider> = { gemini, openai, anthropic }

export function makeProvider(env: (k: string) => string | undefined, f: typeof fetch): AiProvider {
  const make = Object.hasOwn(PROVIDERS, env('AI_PROVIDER') ?? '') ? PROVIDERS[env('AI_PROVIDER')!] : null
  const model = env('AI_MODEL'), key = env('AI_API_KEY')
  if (!make || !model || !key) throw new HttpError(503, 'not_configured', 'AI belum disetel di server.')
  return make({ model, key, baseUrl: env('AI_BASE_URL')?.replace(/\/$/, '') || undefined, fetch: f })
}
