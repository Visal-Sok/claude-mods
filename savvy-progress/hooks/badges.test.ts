// Run and planned metadata as badges: what each badge says and how it is filled.

import { expect, test } from 'claude-code/testing'

import type { AgentRun } from '../types'
import { badgeFill, badgesSvg, plannedBadges, runBadges } from './badges'

const run = (over: Partial<AgentRun> = {}): AgentRun => ({
  id: 'a1',
  agentId: 'a1',
  type: 'savvy-flow:savvy-work',
  description: 'Hello',
  model: 'claude-opus-5-5',
  status: 'done',
  startedAt: 0,
  contextTokens: 0,
  contextMax: 1_000_000,
  tokens: 0,
  steps: 0,
  round: 1,
  ...over,
})

test('a run shows tier, model and effort as separate badges', () => {
  const badges = runBadges(run({ effort: 'low' }))
  expect(badges.map(b => b.text)).toEqual(['work', 'Opus 5.5', 'low'])
  expect(badges.map(b => b.kind)).toEqual(['tier', 'plain', 'plain'])
})

test('a run without a seen effort leaves the effort badge out', () => {
  expect(runBadges(run()).map(b => b.text)).toEqual(['work', 'Opus 5.5'])
})

test('round, error and review get their own badges, review last', () => {
  const badges = runBadges(run({ round: 2, status: 'failed', review: 'returned' }))
  expect(badges.map(b => b.text)).toEqual(['work', 'Opus 5.5', 'round 2', 'error', 'returned'])
  expect(badges.slice(-2).map(b => b.kind)).toEqual(['failed', 'returned'])
})

test('an agent outside the flow is badged by its own type', () => {
  expect(runBadges(run({ type: 'Explore' }))[0]).toEqual({ text: 'Explore', kind: 'tier', color: '#888780' })
})

test('a planned task shows the planned effort, else the tier default, and its dependencies', () => {
  expect(plannedBadges({ n: 2, title: 'x', tier: 'analyse', effort: 'high', after: [1] }).map(b => b.text)).toEqual([
    'analyse',
    'Haiku',
    'high',
    'after 1',
  ])
  expect(plannedBadges({ n: 1, title: 'x', tier: 'deep', after: [] }).map(b => b.text)).toEqual(['deep', 'Opus', 'high'])
})

test('tier and outcome badges are filled; plain ones take the neutral fill', () => {
  expect(badgeFill({ text: 'deep', kind: 'tier', color: '#378ADD' })).toBe('#378ADD')
  expect(badgeFill({ text: 'accepted', kind: 'accepted' })).toBe('#3B9C5F')
  expect(badgeFill({ text: 'error', kind: 'failed' })).toBe('#D0453F')
  expect(badgeFill({ text: 'Opus 5.5', kind: 'plain' })).toBeUndefined()
})

test('the desktop drawing has one pill per badge, text escaped, and reports its width', () => {
  const { svg, width } = badgesSvg(0, 20, [
    { text: 'work', kind: 'tier', color: '#BA7517' },
    { text: 'a<b', kind: 'plain' },
  ])
  expect(svg.match(/<rect /g)?.length).toBe(2)
  expect(svg).toContain('a&lt;b')
  expect(width).toBeGreaterThan(0)
})
