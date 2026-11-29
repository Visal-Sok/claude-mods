// Review outcomes per run, effort on planned tasks, per-tier totals, and no cost anywhere.

import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const PLUGIN = 'savvy-progress'
const PROGRESS = 'mcp__savvy-progress__progress'
const pane = { title: '', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} } as const

const TASKS = [
  { title: 'Write the parser', tier: 'work' },
  { title: 'Profile the sales sheet', tier: 'analyse', effort: 'high' },
  { title: 'Bump the version', tier: 'lightwork' },
  { title: 'Small fix', tier: 'work', effort: 'low' },
]

async function session($: Engine, on: On) {
  mock.clock(on, { now: Date.parse('2026-11-29T10:00:00Z') })
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  let n = 0
  on('agent.spawn', (_$, e) => ({ model: e.subagentType.includes('analyse') ? 'claude-haiku-5-5' : 'claude-opus-5-5', agentId: `a${++n}` }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  await $.tool.call({ tool: PROGRESS, title: 'Ship it', phase: 'delegate', tasks: TASKS } as never)
}

let calls = 0
const spawn = ($: Engine, description: string, tier: string) =>
  $.agent.spawn({
    tool_use_id: `tu-${++calls}`,
    prompt: 'do it',
    description,
    subagentType: `savvy-flow:savvy-${tier}`,
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'claude-opus-5-5',
    background: true,
    fork: false,
  } as never)

const finish = ($: Engine, agentId: string, tokens = 1000) =>
  $.turn.complete({
    answer: 'ok',
    durationMs: 1,
    isAborted: false,
    turnId: `t-${agentId}`,
    reason: 'answer',
    agentId,
    usage: { model: 'claude-opus-5-5', input_tokens: tokens, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  } as never)

// Every Text the terminal pane draws, flattened to lines.
async function paneText($: Engine): Promise<string> {
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'Pane', requestId: 'savvy-agents', props: pane })
  const texts = (await ui.findAll({ type: 'Text' })).map(el => String(el.text ?? ''))
  await ui.unmount()
  return texts.join('\n')
}

async function desktopPane($: Engine): Promise<string> {
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', component: 'Pane', requestId: 'savvy-agents', props: pane })
  const svg = (await ui.findAll({ type: 'Svg' })).map(el => `${String(el.props.source)}\n${String(el.props.alt)}`).join('\n')
  const texts = (await ui.findAll({ type: 'Text' })).map(el => String(el.text ?? ''))
  await ui.unmount()
  return `${svg}\n${texts.join('\n')}`
}

test('review: a returned run and the accepted retry are marked, and done counts accepted tasks', async ($, on) => {
  await session($, on)
  await spawn($, 'Write the parser', 'work')
  await finish($, 'a1')
  expect(await $.tool.call({ tool: PROGRESS, phase: 'review', review: { task: 1, outcome: 'returned' } } as never)).toMatchObject({
    result: 'ok: Review 0/4',
  })

  await spawn($, 'Write the parser', 'work')
  await finish($, 'a2')
  // No `done` in the call: accepting a task counts it.
  expect(await $.tool.call({ tool: PROGRESS, review: [{ task: 1, outcome: 'accepted' }] } as never)).toMatchObject({
    result: 'ok: Review 1/4',
  })

  const text = await paneText($)
  expect(text).toMatch(/ round 2 \s+ accepted /)
  expect(text).toMatch(/returned/)
  expect(text).toMatch(/1 accepted · 1 returned/)
})

test('review: a task with no run yet is reported, not invented', async ($, on) => {
  await session($, on)
  const out = await $.tool.call({ tool: PROGRESS, review: { task: 3, outcome: 'accepted' } } as never)
  expect(out).toMatchObject({ result: 'ok: Tasks 0/4 (review: no run of task 3 yet)' })
  expect(await paneText($)).not.toMatch(/accepted/)
})

test('review: an explicit done wins over the accepted count', async ($, on) => {
  await session($, on)
  await spawn($, 'Write the parser', 'work')
  await finish($, 'a1')
  const out = await $.tool.call({ tool: PROGRESS, done: 3, review: { task: 1, outcome: 'accepted' } } as never)
  expect(out).toMatchObject({ result: 'ok: Tasks 3/4' })
})

test('effort: planned rows show the effort the plan chose, else the tier default', async ($, on) => {
  await session($, on)
  const text = await paneText($)
  expect(text).toMatch(/1\. Write the parser/)
  expect(text).toMatch(/ work \s+ Opus \s+ medium /)
  expect(text).toMatch(/ analyse \s+ Haiku \s+ high /)
  expect(text).toMatch(/ lightwork \s+ Opus \s+ low /)
  expect(text).toMatch(/ work \s+ Opus \s+ low /)
})

test('effort: an effort outside the known levels falls back to the tier default', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: PROGRESS, tasks: [{ title: 'Odd', tier: 'work', effort: '__proto__' }] } as never)
  const text = await paneText($)
  expect(text).toMatch(/ work \s+ Opus \s+ medium /)
  expect(text).not.toMatch(/__proto__/)
})

test('tiers: the pane sums runs, tokens and time per tier', async ($, on) => {
  await session($, on)
  await spawn($, 'Write the parser', 'work')
  await spawn($, 'Small fix', 'work')
  await spawn($, 'Profile the sales sheet', 'analyse')
  await finish($, 'a1', 2000)
  await finish($, 'a2', 3000)
  await finish($, 'a3', 500)

  const text = await paneText($)
  expect(text).toMatch(/ work \s+×2 · 5k/)
  expect(text).toMatch(/ analyse \s+×1 · 500/)
  expect(text).not.toMatch(/lightwork ×/)
  expect(await desktopPane($)).toMatch(/>work<\/text>.*?×2 · 5k/s)
})

test('cost: no price or dollar figure is drawn on either surface', async ($, on) => {
  await session($, on)
  await spawn($, 'Write the parser', 'work')
  await finish($, 'a1', 50_000)
  expect(await paneText($)).not.toMatch(/\$|Cost/)
  expect(await desktopPane($)).not.toMatch(/\$|Cost/)
})

test('deep: a planned deep task shows Opus at high, or the effort the plan chose', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: PROGRESS, tasks: [{ title: 'Scout the auth module', tier: 'deep' }, { title: 'Map the queue', tier: 'savvy-deep', effort: 'medium' }] } as never)
  const text = await paneText($)
  expect(text).toMatch(/ deep \s+ Opus \s+ high /)
  expect(text).toMatch(/ deep \s+ Opus \s+ medium /)
})

test('deep: a savvy-deep run is its own tier in the per-tier strip', async ($, on) => {
  await session($, on)
  await $.tool.call({ tool: PROGRESS, tasks: [{ title: 'Scout the auth module', tier: 'deep' }] } as never)
  await spawn($, 'Scout the auth module', 'deep')
  await finish($, 'a1', 2000)
  const text = await paneText($)
  expect(text).toMatch(/ deep \s+×1 · 2k/)
  expect(text).not.toMatch(/other ×/)
})

// Moving on: the first prompt after a closed flow clears its band and finished runs.
const band = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 4, bodyColumns: 100, scroll: { offset: 0, bodyRows: 4 }, view: {} }

const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' as const } })

async function bandText($: Engine): Promise<string> {
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'AbovePrompt', props: band })
  const texts = (await ui.findAll({ type: 'Text' })).map(el => String(el.text ?? ''))
  await ui.unmount()
  return texts.join('\n')
}

test('handover: the next prompt after a closed flow clears the band and finished runs, running ones stay', async ($, on) => {
  await session($, on)
  await spawn($, 'Write the parser', 'work')
  await finish($, 'a1')
  await spawn($, 'Bump the version', 'lightwork')
  await $.tool.call({ tool: PROGRESS, finished: true } as never)
  expect(await bandText($)).toMatch(/Ship it/)

  await $.prompt.submit(typed('now something else'))

  expect(await bandText($)).not.toMatch(/Ship it/)
  const text = await paneText($)
  expect(text).not.toMatch(/Write the parser/)
  expect(text).toMatch(/Bump the version/)
})

test('handover: a prompt during an open flow leaves it alone', async ($, on) => {
  await session($, on)
  await spawn($, 'Write the parser', 'work')
  await finish($, 'a1')

  await $.prompt.submit(typed('how is it going?'))

  expect(await bandText($)).toMatch(/Ship it/)
  expect(await paneText($)).toMatch(/Write the parser/)
})

test('handover: a message that is not the person typing leaves a closed flow up', async ($, on) => {
  await session($, on)
  await spawn($, 'Write the parser', 'work')
  await finish($, 'a1')
  await $.tool.call({ tool: PROGRESS, finished: true } as never)

  await $.prompt.submit({ text: 'report from a worker', wait: false, origin: { kind: 'peer' } } as never)

  expect(await bandText($)).toMatch(/Ship it/)
  expect(await paneText($)).toMatch(/Write the parser/)
})
