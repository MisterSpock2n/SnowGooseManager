export type ChecklistLine = { id: string; kind: 'item' | 'heading'; text: string }

export type Checklist = {
  id: string
  title: string
  category: string | null
  description: string | null
  items: ChecklistLine[]
  created_by_name: string | null
  updated_by_name: string | null
  created_at: string
  updated_at: string
}

export function lineId() {
  return Math.random().toString(36).slice(2, 10)
}

export function cleanLines(raw: unknown): ChecklistLine[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((l): l is Partial<ChecklistLine> => typeof l === 'object' && l !== null)
    .map((l) => ({ id: String(l.id ?? lineId()), kind: l.kind === 'heading' ? 'heading' : 'item', text: String(l.text ?? '') }) as ChecklistLine)
}

// One line per row. Lines starting with "#" (or ending with ":") become section headings.
// Leading bullets like "-", "*", "[ ]" or "1." are removed.
export function parseBulk(text: string): ChecklistLine[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      if (l.startsWith('#')) return { id: lineId(), kind: 'heading', text: l.replace(/^#+\s*/, '') }
      const stripped = l.replace(/^(?:[-*•]|\[\s?\]|\d+[.)])\s*/, '')
      if (/:\s*$/.test(stripped) && stripped.length <= 60) return { id: lineId(), kind: 'heading', text: stripped.replace(/:\s*$/, '') }
      return { id: lineId(), kind: 'item', text: stripped }
    }) as ChecklistLine[]
}

export function itemCount(lines: ChecklistLine[]) {
  return lines.filter((l) => l.kind === 'item').length
}

export function formatUpdated(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' })
}

export const CHECKLIST_TEMPLATES: { title: string; category: string; description: string; lines: string }[] = [
  {
    title: 'Guest room turnover',
    category: 'Housekeeping',
    description: 'Complete after each checkout before the room is marked ready.',
    lines: `# Bedroom
Strip beds and check mattress pads
Make beds with fresh linens
Dust surfaces, headboard and lamps
Check under beds and in drawers for left items
Empty trash and replace liners
Vacuum floors and rugs
# Bathroom
Clean and disinfect toilet, sink and shower
Replace towels and bath mat
Restock toiletries and toilet paper
Wipe mirror and fixtures
Mop floor
# Final check
Test lights, TV remote and thermostat
Check air purifier is running
Set thermostat for arrival
Note any maintenance issues as a MAF`,
  },
  {
    title: 'Breakfast setup',
    category: 'Breakfast',
    description: '',
    lines: `# Before guests arrive
Start coffee and hot water
Set out cups, plates and silverware
Stock juice, milk and cream
Set out cereal, fruit and pastries
Check napkins and condiments
# After service
Put away perishables and label leftovers
Wipe tables and counters
Run dishwasher
Note anything running low for the shopping list`,
  },
  {
    title: 'Nightly closing',
    category: 'Front desk',
    description: '',
    lines: `Lock exterior doors
Check common-area lights and fireplaces
Confirm tomorrow's arrivals and room assignments
Check the hot tub cover is on
Turn down common-area thermostats
Take out kitchen trash`,
  },
]
