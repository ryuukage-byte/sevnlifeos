// Satu sumber skema AI, dipakai klien (Vite) dan Edge Function (Deno).
import { z } from 'zod'
export const extractOut = z.object({
  insights: z.array(z.object({
    kind: z.enum(['experience', 'work', 'nutrition', 'activity', 'learning', 'finance', 'social', 'spiritual', 'reflection', 'sleep']),
    title: z.string().min(1).max(120),
    /** Wajib kutipan persis dari teks; baris tanpa bukti dibuang. */
    evidence: z.string().min(1),
    amount: z.number().nullable(), currency: z.enum(['JPY', 'IDR', 'USD']).nullable(),
    duration_min: z.number().nullable(), quantity: z.string().nullable(),
  })).max(30),
})
export const correctOut = z.object({
  corrected_text: z.string(),
  notes: z.array(z.object({ from: z.string(), to: z.string(), why: z.string() })).max(40),
})
export const compileOut = z.object({
  narrative: z.string(), key_events: z.array(z.string()).max(12),
  reflections: z.array(z.string()).max(8), open_questions: z.array(z.string()).max(8),
})
export const receiptOut = z.object({
  merchant: z.string().nullable(), date: z.string().nullable(), total: z.number().nullable(),
  currency: z.enum(['JPY', 'IDR', 'USD']).nullable(), total_only: z.boolean(),
  items: z.array(z.object({ name: z.string(), amount: z.number().nullable(), qty: z.number() })).max(80),
})
export const AI_TASKS = { extract: extractOut, correct: correctOut, compile: compileOut, receipt: receiptOut } as const
export type AiTask = keyof typeof AI_TASKS
export type AiOut<K extends AiTask> = z.infer<(typeof AI_TASKS)[K]>
/** Isi permintaan: seminimal mungkin. `text` untuk extract/correct/compile, `image_base64` untuk receipt. */
export const aiRequest = z.object({
  task: z.enum(['extract', 'correct', 'compile', 'receipt']),
  text: z.string().max(20000).optional(),
  image_base64: z.string().max(8_000_000).optional(), mime: z.string().optional(),
})
export type AiRequest = z.infer<typeof aiRequest>
