import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentRun, Flow, Panel } from '../types'
import type { Badge } from './badges'
import { BADGE_INK, PLAIN_BG, PLAIN_FG, badgeFill, plannedBadges, runBadges } from './badges'
import { H, rowSvg } from './band'
import { ACCENT, DONE, EFFORTS, OUTCOMES, PANE, PHASES, STEP_BRIEF, STEP_TOOL, TIERS, TOOL } from './constants'
import { CLAY } from './crabs'
import type { ProgressInput } from './flow'
import {
  acceptedTasks,
  applyReviews,
  blank,
  byTier,
  clampDone,
  isNewFlow,
  label,
  merge,
  plannedOf,
  ratio,
  reviewSummary,
  reviewsOf,
  totals,
  withRunning,
} from './flow'
import {
  AGENT_H,
  COMPACT_H,
  LINE_H,
  PLANNED_H,
  TIERS_H,
  agentSvg,
  compactSvg,
  gridSvg,
  gridTiles,
  headerHeight,
  headerSvg,
  plannedSvg,
  tierText,
  tiersSvg,
} from './panel'
import { S, bar, fmtTime, fmtTokens, norm } from './text'
import { colorOf, ctxOf, elapsed, isSavvy, knownTier, modelName, progressOf, tierOf, windowOf } from './tiers'

// The engine lists what a module reads and writes from atoms declared in that module, so they live here.
const flow = atom({ plugin: 'savvy-progress', key: 'flow' } as const, null)
const agents = atom({ plugin: 'savvy-progress', key: 'agents' } as const, [])
const panel = atom({ plugin: 'savvy-progress', key: 'panel' } as const, {
  isCompact: false,
  isDoneCollapsed: false,
  autoOpenedFor: '',
})
const now = atom({ plugin: 'savvy-progress', key: 'now' } as const, 0)

const STATUS_GLYPH: Record<string, string> = { running: '●', done: '✓', failed: '✗', planned: '◷' }

// Opens the agents pane, or closes it when it is up; true when it ends up open.
async function togglePane($: EngineInterface): Promise<boolean> {
  const isOpen = (await $.ui.panes()).some(p => p.id === PANE)
  if (isOpen) {
    await $.ui.close({ id: PANE })
    return false
  }
  const at = await $.clock.now()
  await update($, now, () => at)
  await $.ui.open({ id: PANE, title: S.pane })
  return true
}

async function autoOpen($: EngineInterface, key: string): Promise<void> {
  const p = await read($, panel)
  if (p.autoOpenedFor === key) return
  await update($, panel, prev => ({ ...prev, autoOpenedFor: key }))
  void $.ui.open({ id: PANE, title: S.pane })
}

const PROGRESS_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short name of the overall task, a few words.' },
    total: { type: 'integer', minimum: 0, description: 'Number of planned worker tasks.' },
    done: { type: 'integer', minimum: 0, description: 'Number of tasks accepted after review. Left out with `review`, the accepted tasks are counted.' },
    phase: { type: 'string', enum: [...PHASES] },
    finished: { type: 'boolean', description: 'True once the flow is closed.' },
    tasks: {
      type: 'array',
      description:
        'The planned worker tasks in order, numbered from 1. Each title must equal the Agent tool `description` the task will be delegated with, so the panel can match runs to tasks.',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'A few words; reused verbatim as the Agent description.' },
          tier: { type: 'string', enum: [...TIERS] },
          effort: { type: 'string', enum: [...EFFORTS], description: 'The effort the task will be delegated with; leave out for the tier default.' },
          after: { type: 'array', items: { type: 'integer' }, description: 'Numbers of the tasks this one waits for.' },
        },
        required: ['title', 'tier'],
      },
    },
    review: {
      type: 'array',
      description: 'Your verdict on returned work: each entry marks the latest run of that task as accepted or returned.',
      items: {
        type: 'object',
        properties: {
          task: { type: 'integer', minimum: 1, description: 'The task number from `tasks`.' },
          outcome: { type: 'string', enum: [...OUTCOMES] },
        },
        required: ['task', 'outcome'],
      },
    },
  },
} as const

const STEP_SCHEMA = {
  type: 'object',
  properties: {
    done: { type: 'integer', minimum: 0, description: 'Steps finished so far.' },
    total: { type: 'integer', minimum: 1, description: 'Steps planned; may change if the plan changes.' },
    note: { type: 'string', description: 'The step in progress, a few words.' },
  },
  required: ['done'],
} as const

const usageTokens = (u: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number }): number =>
  (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0)

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.tool.register({
      name: 'progress',
      description:
        'Report /savvy-flow progress to the progress bar above the prompt and the agents panel. ' +
        'Call it after presenting the plan (title, total, tasks with tier and effort, phase "delegate"), after reviewing returned work (review: accepted or returned per task), ' +
        'when switching phase or re-planning (tasks), and once at the end with finished: true. Fields left out keep their previous value. ' +
        'For the main session only: a call from a subagent is ignored (workers report with `step`).',
      inputSchema: PROGRESS_SCHEMA,
    })
    await $.tool.register({
      name: 'step',
      description:
        'For savvy-flow workers: report progress on your own task to the agents panel. ' +
        'Right after reading the brief, call it with `total` (your plan in 3-8 steps) and `done: 0`; ' +
        'call it again as each step finishes, and once more right before your final report with `done` equal to `total` when the task is done. ' +
        'Cheap and silent: it only draws a bar.',
      inputSchema: STEP_SCHEMA,
      // In every agent's tool list, not behind ToolSearch: workers do not go looking for it.
      isDeferred: false,
    })
    await $.command.register({
      name: 'agents-info',
      description: 'Show or hide the panel of subagents: running, finished and planned, with model, context, tokens, time and review',
    })

    // Ticks the running agents' clocks; quiet when nothing runs.
    $.clock.every(1000, () => {
      void (async () => {
        const list = await read($, agents)
        if (!list.some(a => a.status === 'running')) return
        const at = await $.clock.now()
        await update($, now, () => at)
      })()
    })
    return started
  })

  on('command.run', { command: 'agents-info' }, async ($, e) => {
    // `/agents-info open` opens the panel, or brings it forward from behind another tab, without toggling it.
    if ((e.args ?? '').trim() === 'open') {
      const at = await $.clock.now()
      await update($, now, () => at)
      await $.ui.open({ id: PANE, title: S.pane })
      return { text: S.opened }
    }
    const isOpen = await togglePane($)
    return { text: isOpen ? S.opened : S.closed }
  })

  // Moving on: the person's first prompt after a closed flow takes its band down and
  // clears the finished runs; running agents stay. An open flow, and anything not typed
  // by the person (a worker's hand-back, a notification), leave it alone.
  on('prompt.submit', async ($, e, next) => {
    const isPerson = e.origin.kind === 'composer' || e.origin.kind === 'bridge'
    if (isPerson && !e.isMeta && (await read($, flow))?.isFinished) {
      await update($, flow, () => null)
      await update($, agents, list => list.filter(a => a.status === 'running'))
    }
    return next(e)
  })

  on('tool.call', { tool: TOOL }, async ($, e) => {
    // The flow is the main session's: a call from a worker's loop carries its agentId
    // and changes nothing, or any subagent could rename, finish or reset the flow.
    if (e.agentId) return { result: 'ignored: only the main session reports the flow' }
    const input = e as unknown as ProgressInput
    const prev = await read($, flow)
    if (isNewFlow(prev, input) && input.title !== undefined) {
      // A new flow starts with a clean list; agents still running stay.
      await update($, agents, list => list.filter(a => a.status === 'running'))
    }
    let next = (await update($, flow, p => merge(p, input))) ?? blank()

    const reviews = reviewsOf(input)
    let missing: number[] = []
    if (reviews.length) {
      const list = await read($, agents)
      const applied = applyReviews(list, next, reviews)
      missing = applied.missing
      await update($, agents, () => applied.list)
      // Without its own `done`, a review call counts the accepted tasks.
      if (input.done === undefined) {
        const done = clampDone(next.total, acceptedTasks(next, applied.list))
        next = (await update($, flow, p => (p ? { ...p, done } : p))) ?? next
      }
    }

    if (input.tasks?.length) await autoOpen($, next.title)
    const note = missing.length ? ` (review: no run of task ${missing.join(', ')} yet)` : ''
    return { result: `ok: ${label(next)}${note}` }
  })

  // A worker's own progress: the call runs in the worker's loop, so agentId names it.
  on('tool.call', { tool: STEP_TOOL }, async ($, e) => {
    const input = e as unknown as { done?: number; total?: number; note?: string }
    const agentId = e.agentId
    if (!agentId) return { result: 'ignored: only subagents report steps' }
    let matched = false
    await update($, agents, list =>
      list.map(a => {
        if (a.agentId !== agentId) return a
        matched = true
        const total = Math.max(0, Math.round(input.total ?? a.stepTotal ?? 0))
        const done = Math.max(0, Math.round(input.done ?? a.stepDone ?? 0))
        return { ...a, stepTotal: total, stepDone: total ? Math.min(total, done) : done, stepNote: input.note?.trim() || undefined }
      }),
    )
    return { result: matched ? 'ok' : `ignored: no panel row for agent ${agentId}` }
  })

  on('agent.spawn', async ($, e, next) => {
    const isUnbriefed = isSavvy(e.subagentType) && !e.prompt.includes(STEP_TOOL)
    const started = await next(isUnbriefed ? { ...e, prompt: e.prompt + STEP_BRIEF } : e)
    if (started.deny !== undefined) return started

    const at = await $.clock.now()
    await update($, agents, list => {
      const round = 1 + list.filter(a => norm(a.description) === norm(e.description) && e.description).length
      const run: AgentRun = {
        id: started.agentId ?? e.tool_use_id,
        agentId: started.agentId,
        type: e.subagentType,
        description: e.description,
        model: started.model,
        status: 'running',
        startedAt: at,
        contextTokens: 0,
        contextMax: windowOf(started.model),
        tokens: 0,
        steps: 0,
        round,
      }
      return [...list.filter(a => a.id !== run.id), run].slice(-200)
    })
    await update($, now, () => at)
    if (isSavvy(e.subagentType)) {
      // A worker launched before any plan was reported still raises the band.
      await update($, flow, (prev): Flow =>
        prev && !prev.isFinished ? { ...prev, phase: prev.phase === 'plan' ? 'delegate' : prev.phase } : { ...blank(), phase: 'delegate' },
      )
      const f = await read($, flow)
      await autoOpen($, f && !f.isFinished ? f.title : 'savvy-flow')
    } else if (options.autoOpen === 'any') {
      await autoOpen($, 'any-agent')
    }
    return started
  })

  // Each model request of a subagent: live context and tokens.
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    const agentId = e.agentId
    const usage = result.usage
    if (!agentId || !usage) return result

    const model = usage.model || e.model
    await update($, agents, list =>
      list.map((a): AgentRun =>
        a.agentId !== agentId
          ? a
          : {
              ...a,
              model,
              effort: typeof e.effort === 'string' ? e.effort : a.effort,
              status: 'running',
              endedAt: undefined,
              contextTokens: usageTokens(usage) + (usage.cache_read_input_tokens || 0),
              contextMax: windowOf(model),
              // Cache reads are the same context re-read on every request; summing them
              // inflates the total far past what the run spent, so they stay out.
              tokens: a.tokens + usageTokens(usage),
              steps: a.steps + 1,
            },
      ),
    )
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const agentId = e.agentId
    if (agentId) {
      const at = await $.clock.now()
      await update($, agents, list =>
        list.map((a): AgentRun => {
          if (a.agentId !== agentId) return a
          // A run whose steps went unseen still gets the turn's own sum.
          const fallback = a.steps === 0 && e.usage
          return {
            ...a,
            status: e.reason === 'answer' ? 'done' : 'failed',
            endedAt: at,
            ...(fallback && e.usage ? { model: e.usage.model || a.model, tokens: usageTokens(e.usage) } : {}),
          }
        }),
      )
      await update($, now, () => at)
    }
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const list = await read($, agents)
    const f = await read($, flow)
    const p: Panel = await read($, panel)
    const at = Math.max(await read($, now), ...list.map(a => a.startedAt), 0)

    const running = list.filter(a => a.status === 'running').reverse()
    const finished = list.filter(a => a.status !== 'running').reverse()
    const planned = plannedOf(f, list)
    const t = totals(list, at)
    const tiers = byTier(list, at)
    const reviewed = reviewSummary(list)
    // The pane's title says "Agents"; inside, only the flow's own name.
    const title = f && !f.isFinished ? f.title : ''
    const tiersLine = tiers.map(tierText).join('   ')

    const toggleCompact = (
      <Button
        key="compact"
        label={p.isCompact ? S.expand : S.collapse}
        plain
        onPress={() => update($, panel, prev => ({ ...prev, isCompact: !prev.isCompact }))}
      />
    )
    const toggleDone = (
      <Button
        key="done"
        label={`${p.isDoneCollapsed ? '▸' : '▾'} ${S.finished} · ${finished.length}`}
        plain
        onPress={() => update($, panel, prev => ({ ...prev, isDoneCollapsed: !prev.isDoneCollapsed }))}
      />
    )
    const isEmpty = list.length === 0 && planned.length === 0
    const summary = [`${fmtTokens(t.tokens)} ${S.tokensWord}`, fmtTime(t.time), reviewed].filter(Boolean).join(' · ')

    if (e.surface === 'desktop' && 'Svg' in ui) {
      const { Svg } = ui
      const W = Math.max(240, Math.min(900, (e.props.bodyColumns || 40) * 8 - 8))
      const section = (key: string, text: string) => (
        <Text key={key} dimColor>
          {text}
        </Text>
      )

      if (p.isCompact) {
        return (
          <Box flexDirection="column" gap={1}>
            <Svg source={compactSvg(W, list, planned, t)} alt={`${list.length} ${S.agentsCount}, ${summary}`} width={W} height={COMPACT_H} />
            {toggleCompact}
          </Box>
        )
      }
      const shownDone = p.isDoneCollapsed ? 0 : finished.length
      const lines = 1 + (isEmpty ? 1 : 0) + (running.length > 0 ? 1 : 0) + (finished.length > 0 ? 1 : 0) + (planned.length > 0 ? 1 : 0)
      const gridH =
        headerHeight(title) + (tiers.length ? TIERS_H : 0) + lines * LINE_H + (running.length + shownDone) * AGENT_H + planned.length * PLANNED_H
      return (
        <Box flexDirection="column">
          {/* The grid sizes the pane; the content is placed over it, as an
              absolute Box paints over the siblings before it. */}
          {gridTiles(gridH).map((tileH, i) => (
            <Svg key={`grid-${i}`} source={gridSvg(W, tileH)} alt="dotted grid" width={W} height={tileH} />
          ))}
          <Box flexDirection="column" position="absolute" top={0} left={0} right={0}>
            <Svg source={headerSvg(W, title, t, list)} alt={title ? `${title}: ${summary}` : summary} width={W} height={headerHeight(title)} />
            {tiers.length > 0 && <Svg key="tiers" source={tiersSvg(W, tiers)} alt={tiersLine} width={W} height={TIERS_H} />}
            {toggleCompact}
            {isEmpty && <Text dimColor>{S.empty}</Text>}
            {running.length > 0 && section('h-run', `${S.running} · ${running.length}`)}
            {running.map(a => (
              <Svg key={a.id} source={agentSvg(W, a, at)} alt={`${a.description}: ${modelName(a.model)}, ${S.isRunning}`} width={W} height={AGENT_H} />
            ))}
            {finished.length > 0 && toggleDone}
            {!p.isDoneCollapsed &&
              finished.map(a => (
                <Svg
                  key={a.id}
                  source={agentSvg(W, a, at)}
                  alt={`${a.description}: ${modelName(a.model)}, ${a.review ? S[a.review] : S.isFinished}`}
                  width={W}
                  height={AGENT_H}
                />
              ))}
            {planned.length > 0 && section('h-plan', `${S.planned} · ${planned.length}`)}
            {planned.map(pl => (
              <Svg key={`plan-${pl.n}`} source={plannedSvg(W, pl)} alt={`${pl.n}. ${pl.title}: ${S.isPlanned}`} width={W} height={PLANNED_H} />
            ))}
          </Box>
        </Box>
      )
    }

    // Terminal: the same content in text rows.
    const cols = Math.max(24, e.props.bodyColumns || 40)
    const barW = Math.max(6, Math.min(20, cols - 34))
    // Each badge a padded run on its fill, one space between them.
    const badgeRuns = (badges: Badge[]) =>
      badges.map((b, i) => {
        const fill = badgeFill(b)
        return (
          <Text key={`${i}-${b.text}`}>
            {i ? ' ' : ''}
            <Text backgroundColor={fill ?? PLAIN_BG} color={fill ? BADGE_INK : PLAIN_FG} bold={Boolean(fill)}>
              {` ${b.text} `}
            </Text>
          </Text>
        )
      })
    const row = (a: AgentRun) => {
      const color = colorOf(tierOf(a.type))
      const ctx = ctxOf(a)
      const progress = progressOf(a)
      const steps = a.stepTotal ? `${a.stepDone ?? 0}/${a.stepTotal}${a.stepNote ? ' ' + a.stepNote : ''} · ` : ''
      return (
        <Box key={a.id} flexDirection="column" marginBottom={1}>
          <Box flexDirection="row" gap={1}>
            <Text color={color}>▣</Text>
            <Text bold wrap="truncate-end">
              {a.description || a.type}
            </Text>
            <Text color={a.status === 'failed' ? 'red' : a.status === 'done' ? 'green' : color}>{STATUS_GLYPH[a.status]}</Text>
          </Box>
          <Text wrap="truncate-end">
            {'  '}
            {badgeRuns(runBadges(a))}
          </Text>
          <Text wrap="truncate-end">
            {'  '}
            {progress === null ? <Text dimColor>{bar(ctx / 100, barW)}</Text> : <Text color={color}>{bar(progress, barW)}</Text>}
            <Text dimColor>
              {' '}
              {steps}
              {S.ctx} {ctx}% · {fmtTokens(a.contextTokens)} {fmtTime(elapsed(a, at))}
            </Text>
          </Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between">
          <Text bold wrap="truncate-end">
            {title}
          </Text>
          {toggleCompact}
        </Box>
        <Text dimColor>{summary}</Text>
        {tiers.length > 0 && (
          <Text wrap="truncate-end">
            {tiers.map((ts, i) => (
              <Text key={ts.tier}>
                {i ? '   ' : ''}
                {badgeRuns([{ text: ts.tier, kind: 'tier', color: colorOf(ts.tier) }])}
                <Text dimColor> {tierText(ts).slice(ts.tier.length + 1)}</Text>
              </Text>
            ))}
          </Text>
        )}
        {p.isCompact ? (
          <Text wrap="truncate-end">
            {[...running, ...finished].map(a => (
              <Text key={a.id} color={colorOf(tierOf(a.type))}>
                {STATUS_GLYPH[a.status]}{' '}
              </Text>
            ))}
            {planned.map(pl => (
              <Text key={`plan-${pl.n}`} dimColor>
                ◷{' '}
              </Text>
            ))}
          </Text>
        ) : (
          <Box flexDirection="column" marginTop={1}>
            {isEmpty && <Text dimColor>{S.empty}</Text>}
            {running.length > 0 && <Text dimColor>{S.running} · {running.length}</Text>}
            {running.map(row)}
            {finished.length > 0 && toggleDone}
            {!p.isDoneCollapsed && finished.map(row)}
            {planned.length > 0 && <Text dimColor>{S.planned} · {planned.length}</Text>}
            {planned.map(pl => {
              const tier = knownTier(pl.tier)
              return (
                <Box key={`plan-${pl.n}`} flexDirection="column" marginBottom={1}>
                  <Text dimColor wrap="truncate-end">
                    <Text color={colorOf(tier)}>▢</Text> {pl.n}. {pl.title} ◷
                  </Text>
                  <Text wrap="truncate-end">
                    {'  '}
                    {badgeRuns(plannedBadges(pl))}
                  </Text>
                </Box>
              )
            })}
          </Box>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const stored = await read($, flow)
    if (stored === null || e.props.hasSurvey) return next(e)
    // Draw this row with the other mods' bands beneath it. Claude Code's own placeholder ({ type: 'engine' }) is
    // never nested: the desktop drops a band that nests it.
    const drawn = await Promise.resolve(next(e)).catch(() => null)
    const below = drawn && typeof drawn === 'object' && (drawn as { type?: string }).type !== 'engine' ? drawn : null

    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const list = await read($, agents)
    const f = withRunning(stored, list)
    const crew = list.length + plannedOf(f, list).length
    const isWorking = list.some(a => a.status === 'running')
    const crewButton = <Button key="savvy-agents" label={`×${crew}`} plain onPress={() => void togglePane($)} />
    const percent = `${Math.round(ratio(f) * 100)}%`
    const dismiss = <Button key="savvy-dismiss" label="✕" plain role="dismiss" onPress={() => update($, flow, () => null)} />

    // The terminal's element table is completed with an `Svg` that draws nothing: test the surface too.
    if (e.surface !== 'terminal' && 'Svg' in ui) {
      const { Svg } = ui
      // About 8 CSS px per reported column; the rest is the count, the dismiss
      // and their gaps. No floor above the slot: a row wider than it would wrap.
      const width = Math.max(180, Math.min(1600, (e.props.bodyColumns || 100) * 8 - 96))
      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" gap={1}>
            <Svg source={rowSvg(f, width, isWorking)} alt={`${f.title}: ${label(f)}, ${percent}`} width={width} height={H} />
            {crewButton}
            {dismiss}
          </Box>
          {below}
        </Box>
      )
    }

    const cols = e.props.bodyColumns
    const titleW = Math.max(8, Math.min(30, f.title.length + 2, Math.floor(cols / 3)))
    const width = Math.max(6, Math.min(40, cols - titleW - 32))
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={2}>
          <Box width={titleW} flexShrink={0}>
            <Text color={f.isFinished ? DONE : ACCENT}>● </Text>
            <Text wrap="truncate-end">{f.title}</Text>
          </Box>
          <Text color={f.isFinished ? DONE : ACCENT}>{bar(ratio(f), width)}</Text>
          <Text bold>{label(f)}</Text>
          <Text dimColor>{percent}</Text>
          <Text color={CLAY}>▣</Text>
          {crewButton}
          {dismiss}
        </Box>
        {below}
      </Box>
    )
  })
}
