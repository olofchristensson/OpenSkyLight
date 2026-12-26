import { z } from 'zod'
import type { AiService, ChatFetch } from './aiService'
import { extractJson, chatFetch } from './aiService'
import { invalid } from './errors'
import type { MagicImportCandidate, MagicImportInput, MagicImportResult } from '@shared/types'
import { parseTextLocally, parseIcsText, detectInputType } from '@shared/magicImport'

const candidateSchema = z.object({
  type: z.enum(['event', 'listItem', 'recipe']),
  title: z.string().min(1).max(300),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  allDay: z.boolean().optional(),
  personName: z.string().max(100).nullable().optional(),
  targetList: z.string().max(100).nullable().optional(),
  note: z.string().max(500).nullable().optional()
})

const aiReplySchema = z.object({
  items: z.array(candidateSchema).max(50)
})

export const MAGIC_IMPORT_SYSTEM_PROMPT = `You are a smart parser for a family calendar/list app. Extract actionable items from the user's input
(emails, school schedules, photos of flyers, PDFs, pasted text, or shopping lists).

Reply with ONLY a JSON object, no prose, no code fences:
{"items":[...]}

Each item should be one of:
1. Event: {"type":"event","title":"Soccer practice","date":"2024-03-15","startTime":"15:00","endTime":"16:30","allDay":false,"personName":"Emma"}
2. List item: {"type":"listItem","title":"Buy milk","targetList":"Groceries"}
3. Recipe: {"type":"recipe","title":"Pasta Carbonara"}

Rules:
- For events: use YYYY-MM-DD dates and 24h HH:MM times. If no time given, set allDay:true with null times.
- For list items: infer targetList from context (e.g., "Groceries", "To-do", "Shopping").
- For recipes: just extract the title.
- personName is optional — only include if clearly mentioned (e.g., "Emma's piano lesson").
- Resolve relative dates using the given today and timezone.
- If the input is a recipe URL, type it as "recipe" with just the dish title.
- Return {"items":[]} if the input contains nothing actionable.`

export function createMagicImportService(deps: { ai: AiService }) {
  const { ai } = deps

  async function parse(
    input: MagicImportInput,
    fetchFn: ChatFetch = chatFetch
  ): Promise<MagicImportResult> {
    if (!input.text.trim() && input.images.length === 0) {
      throw invalid('Paste text, attach a photo, or upload a PDF first')
    }

    const aiStatus = ai.getStatus()
    const inputType = detectInputType(input.text)

    if (inputType === 'ics') {
      return parseIcsText(input.text, input.tz)
    }

    if (!aiStatus.configured) {
      return parseTextLocally(input.text, input.tz)
    }

    try {
      const result = await parseWithAi(input, fetchFn)
      return result
    } catch (err) {
      const local = parseTextLocally(input.text, input.tz)
      local.warnings.push(`AI failed: ${err instanceof Error ? err.message : 'unknown error'} — using local parser`)
      return local
    }
  }

  async function parseWithAi(
    input: MagicImportInput,
    fetchFn: ChatFetch = chatFetch
  ): Promise<MagicImportResult> {
    const today = new Date().toISOString().slice(0, 10)
    const userText = `Today is ${today}. Timezone: ${input.tz}.\n\n${input.text.trim()}`

    const content: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
      { type: 'text', text: userText }
    ]

    for (const img of input.images) {
      const kind = sniffImageKind(img)
      content.push({
        type: 'image_url',
        image_url: { url: `data:${kind};base64,${img}` }
      })
    }

    const text = await ai.complete(
      [
        { role: 'system', content: MAGIC_IMPORT_SYSTEM_PROMPT },
        { role: 'user', content: content.length === 1 ? userText : content }
      ],
      fetchFn
    )

    const parsed = aiReplySchema.safeParse(extractJson(text))
    if (!parsed.success) {
      throw new Error('AI reply did not match expected shape')
    }

    const candidates: MagicImportCandidate[] = parsed.data.items.map((item) => ({
      type: item.type,
      selected: true,
      title: item.title,
      date: item.date ?? null,
      startTime: item.startTime ?? null,
      endTime: item.endTime ?? null,
      allDay: item.allDay ?? (!item.startTime),
      personName: item.personName ?? null,
      targetList: item.targetList ?? null,
      note: item.note ?? null
    }))

    return {
      candidates,
      parseMethod: 'ai',
      warnings: []
    }
  }

  return { parse }
}

export type MagicImportService = ReturnType<typeof createMagicImportService>

const PNG = 'iVBORw0KGgo'
const JPEG = '/9j/'
const PDF = 'JVBERi'
const WEBP = 'UklGR'

function sniffImageKind(b64: string): string {
  if (b64.startsWith(PNG)) return 'image/png'
  if (b64.startsWith(JPEG)) return 'image/jpeg'
  if (b64.startsWith(WEBP)) return 'image/webp'
  if (b64.startsWith(PDF)) return 'application/pdf'
  return 'image/png'
}
