import { AI_TASKS, type AiOut, type AiRequest, type AiTask } from '../../supabase/functions/_shared/aiSchemas'
import { getSettings } from './db'
import { supabase } from './supabase'
/** Panggil AI lewat Edge Function `ai`. null = AI tidak aktif; pakai pembaca lokal. Melempar Error bila gagal. */
export async function askAi<K extends AiTask>(task: K, input: Omit<AiRequest, 'task'>): Promise<AiOut<K> | null> {
  if (!supabase || !(await getSettings()).ai_enabled) return null
  const { data, error } = await supabase.functions.invoke('ai', { body: { task, ...input } })
  if (error) throw error
  return AI_TASKS[task].parse(data) as AiOut<K>
}
