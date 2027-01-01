import { handleAi } from '../_shared/aiHandler.ts'

// Semua logika ada di _shared/aiHandler.ts supaya bisa diuji tanpa Deno.
declare const Deno: { serve(h: (r: Request) => Promise<Response>): void; env: { get(k: string): string | undefined } }
Deno.serve((req) => handleAi(req, { env: (k) => Deno.env.get(k), fetch }))
