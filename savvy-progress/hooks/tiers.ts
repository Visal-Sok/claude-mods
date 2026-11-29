// Which tier a run belongs to, what it runs on, and how far along it is.

import type { AgentRun } from '../types'
import { TIER_COLOR, TIER_MODEL } from './constants'

export const colorOf = (tier: string): string => TIER_COLOR[tier] ?? '#888780'

// A worker of the flow, by its name past an optional `<plugin>:` prefix: the plugin
// name starts with `savvy-` itself, so `savvy-flow:general-purpose` is not one.
export const isSavvy = (type: string): boolean => type.replace(/^[^:]*:/, '').startsWith('savvy-')

// `savvy-work`, or `savvy-flow:savvy-work` when the agents ship in a plugin.
export const tierOf = (type: string): string => {
  const t = type.replace(/^[^:]*:/, '').replace(/^savvy-/, '').toLowerCase()
  return isSavvy(type) && Object.hasOwn(TIER_COLOR, t) ? t : 'other'
}

// A planned task's tier, or 'other' for one the tables do not know.
export const knownTier = (tier: string): string => (Object.hasOwn(TIER_COLOR, tier) ? tier : 'other')

export const modelName = (id: string): string => {
  const m = /(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?!\d))?/i.exec(id)
  const [, family = '', major = '', minor] = m ?? []
  if (!family) return id.replace(/^claude-/, '').replace(/\[.*\]$/, '') || '—'
  return `${family.charAt(0).toUpperCase()}${family.slice(1).toLowerCase()} ${major}${minor ? '.' + minor : ''}`
}

// "Opus · low" for a planned task: the effort the plan chose, else the tier's default.
export const tierModel = (tier: string, effort?: string): string => {
  const m = TIER_MODEL[tier]
  return m ? `${m[0]} · ${effort || m[1]}` : ''
}

// "Opus 5.5 · low" for a run, or just the model when no effort was seen.
export const runModel = (a: AgentRun): string => (a.effort ? `${modelName(a.model)} · ${a.effort}` : modelName(a.model))

// Haiku 4.5 and the Claude 3 models have a 200K window; the rest, Haiku 5.5 included, 1M.
export const windowOf = (model: string): number => (/haiku-4|claude-3/i.test(model) ? 200_000 : 1_000_000)

export const elapsed = (a: AgentRun, at: number): number => (a.endedAt ?? Math.max(at, a.startedAt)) - a.startedAt

// The task's own progress when the worker reports steps; a finished run is full.
export const progressOf = (a: AgentRun): number | null => {
  if (a.status === 'done') return 1
  if (a.stepTotal) return Math.min(1, (a.stepDone ?? 0) / a.stepTotal)
  return null
}

export const ctxOf = (a: AgentRun): number =>
  a.contextMax ? Math.min(100, Math.round((a.contextTokens / a.contextMax) * 100)) : 0
