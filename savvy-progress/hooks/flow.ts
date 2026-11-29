// The flow the orchestrator reports, and the sums the band and the panel draw from it.

import type { AgentRun, Flow, PlannedTask, ReviewOutcome } from '../types'
import { EFFORTS, MAX_AFTER, MAX_REVIEWS, MAX_TASKS, MAX_TITLE, OUTCOMES, PHASES, TIERS } from './constants'
import { S, clip, norm } from './text'
import { elapsed, tierOf } from './tiers'

export type ReviewInput = { task?: number; outcome?: string }

export type ProgressInput = {
  title?: string
  total?: number
  done?: number
  phase?: Flow['phase']
  finished?: boolean
  tasks?: { title?: string; tier?: string; effort?: string; after?: number[] }[]
  review?: ReviewInput | ReviewInput[]
}

export const blank = (): Flow => ({
  title: 'savvy-flow',
  total: 0,
  done: 0,
  running: 0,
  phase: 'plan',
  isFinished: false,
  tasks: [],
})

// A call opens a flow only when it brings one. Fields left out keep their value,
// so a bare `done` or `phase` after the close still belongs to the flow that closed.
const opensFlow = (input: ProgressInput): boolean =>
  input.title !== undefined || input.tasks !== undefined || input.total !== undefined

export const isNewFlow = (prev: Flow | null, input: ProgressInput): boolean =>
  !prev ||
  (prev.isFinished && opensFlow(input)) ||
  (input.title !== undefined && clip(input.title.trim(), MAX_TITLE) !== prev.title)

// Only a known tier or effort is kept: both are later keys into lookup tables.
const tierName = (v: string): string => {
  const t = v.replace(/^savvy-/, '').trim().toLowerCase()
  return TIERS.includes(t) ? t : ''
}

const effortName = (v: unknown): string | undefined => {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : ''
  return EFFORTS.includes(e) ? e : undefined
}

const cleanTasks = (tasks: ProgressInput['tasks']): PlannedTask[] | undefined =>
  tasks
    ?.filter(t => t.title?.trim())
    .slice(0, MAX_TASKS)
    .map(t => ({
      title: (t.title ?? '').trim(),
      tier: tierName(t.tier ?? ''),
      effort: effortName(t.effort),
      after: (t.after ?? []).filter(n => Number.isInteger(n) && n > 0).slice(0, MAX_AFTER),
    }))

export const merge = (prev: Flow | null, input: ProgressInput): Flow => {
  // A new title means a new flow: never carry counters over from an earlier one.
  const base = isNewFlow(prev, input) || !prev ? blank() : { ...blank(), ...prev }
  const tasks = cleanTasks(input.tasks) ?? base.tasks
  const total = Math.min(MAX_TASKS, Math.max(0, Math.round(input.total ?? (input.tasks ? tasks.length : base.total))))
  const done = clampDone(total, input.done ?? base.done)
  const phase = input.phase && PHASES.includes(input.phase) ? input.phase : base.phase
  return {
    ...base,
    title: clip(input.title?.trim() || base.title, MAX_TITLE),
    total,
    done,
    phase: input.finished ? 'close' : phase,
    isFinished: input.finished === undefined ? base.isFinished : input.finished === true,
    tasks,
  }
}

export const clampDone = (total: number, done: number): number => Math.min(total || Infinity, Math.max(0, Math.round(done)))

// --- review: the orchestrator's verdict on a task lands on that task's latest run.

export const reviewsOf = (input: ProgressInput): { task: number; outcome: ReviewOutcome }[] =>
  (Array.isArray(input.review) ? input.review : input.review ? [input.review] : [])
    .slice(0, MAX_REVIEWS)
    .filter(r => Number.isInteger(r?.task) && (r.task ?? 0) > 0 && OUTCOMES.includes(String(r.outcome)))
    .map(r => ({ task: r.task ?? 0, outcome: r.outcome as ReviewOutcome }))

const latestRunOf = (list: AgentRun[], title: string): AgentRun | undefined =>
  [...list].reverse().find(a => norm(a.description) === norm(title))

// Marks each reviewed task's latest run; returns the runs and the task numbers that had none.
export const applyReviews = (
  list: AgentRun[],
  f: Flow,
  reviews: { task: number; outcome: ReviewOutcome }[],
): { list: AgentRun[]; missing: number[] } => {
  const missing: number[] = []
  const marks = new Map<string, ReviewOutcome>()
  for (const r of reviews) {
    const task = f.tasks[r.task - 1]
    const run = task ? latestRunOf(list, task.title) : undefined
    if (run) marks.set(run.id, r.outcome)
    else missing.push(r.task)
  }
  return { list: list.map(a => (marks.has(a.id) ? { ...a, review: marks.get(a.id) } : a)), missing }
}

// Tasks whose latest run was accepted.
export const acceptedTasks = (f: Flow, list: AgentRun[]): number =>
  f.tasks.filter(t => latestRunOf(list, t.title)?.review === 'accepted').length

export const reviewCounts = (list: AgentRun[]) => ({
  accepted: list.filter(a => a.review === 'accepted').length,
  returned: list.filter(a => a.review === 'returned').length,
})

// "1 accepted · 1 returned", or '' before any review.
export const reviewSummary = (list: AgentRun[]): string => {
  const { accepted, returned } = reviewCounts(list)
  if (!accepted && !returned) return ''
  return `${accepted} ${S.accepted} · ${returned} ${S.returned}`
}

// --- what the band and the panel draw.

export const label = (f: Flow): string => {
  if (f.isFinished) return S.done
  if (f.phase === 'plan') return S.plan
  if (f.phase === 'design') return S.design
  const count = f.total ? `${f.done}/${f.total}` : `${f.running} ${S.busy}`
  return `${f.phase === 'review' ? S.review : S.tasks} ${count}`
}

export const ratio = (f: Flow): number => (f.isFinished ? 1 : f.total ? f.done / f.total : 0)

// Workers run in the background by default, so an Agent call returns a few
// milliseconds after its worker starts: counting `running` around the call
// never saw one running. The band reads the flow's running workers from the
// agent list instead.
const isWorker = (f: Flow, a: AgentRun): boolean =>
  tierOf(a.type) !== 'other' || (f.tasks ?? []).some(t => norm(t.title) === norm(a.description))

export const withRunning = (f: Flow, list: AgentRun[]): Flow =>
  f.isFinished ? f : { ...f, running: list.filter(a => a.status === 'running' && isWorker(f, a)).length }

export type Planned = PlannedTask & { n: number }

export const plannedOf = (f: Flow | null, list: AgentRun[]): Planned[] => {
  if (!f || f.isFinished) return []
  const started = new Set(list.map(a => norm(a.description)))
  return (f.tasks ?? []).map((t, i) => ({ ...t, n: i + 1 })).filter(t => !started.has(norm(t.title)))
}

export type Totals = { tokens: number; time: number }

export const totals = (list: AgentRun[], at: number): Totals => {
  const tokens = list.reduce((s, a) => s + a.tokens, 0)
  const start = Math.min(...list.map(a => a.startedAt))
  const end = Math.max(...list.map(a => a.endedAt ?? Math.max(at, a.startedAt)))
  return { tokens, time: list.length ? end - start : 0 }
}

export type TierSum = { tier: string; runs: number; tokens: number; time: number }

// Runs, tokens and summed run time per tier, savvy tiers first, in table order.
export const byTier = (list: AgentRun[], at: number): TierSum[] => {
  const order = [...TIERS, 'other']
  return order
    .map(tier => {
      const runs = list.filter(a => tierOf(a.type) === tier)
      return {
        tier,
        runs: runs.length,
        tokens: runs.reduce((s, a) => s + a.tokens, 0),
        time: runs.reduce((s, a) => s + elapsed(a, at), 0),
      }
    })
    .filter(t => t.runs > 0)
}
