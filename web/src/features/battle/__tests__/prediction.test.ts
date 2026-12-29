/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { expect, it } from 'vitest'

import {
  interpolateBattleSnapshot,
  nextBattleFrame,
  predictLocalPlayer,
  smoothLocalPlayer,
} from '../lib/prediction'
import type { BattleInput, BattleSnapshot } from '../types'

const idle: BattleInput = {
  up: false,
  down: false,
  left: false,
  right: false,
  jump: false,
  shoot: false,
  aim_x: 1,
  aim_y: 0,
}
const right = { ...idle, right: true }
const jump = { ...idle, jump: true }
const player = {
  user_id: 1,
  username: 'me',
  alive: true,
  direction: 1,
  x: 200,
  y: 825,
  vx: 0,
  vy: 0,
  on_ground: true,
  cap_stack: 0,
  round_gain: 0,
  round_loss: 0,
}
const snapshot: BattleSnapshot = {
  type: 'snapshot',
  room_id: 'lobby',
  me: 1,
  ack_seq: 1,
  server_time: 10000,
  map_width: 1600,
  map_height: 900,
  player_speed: 260,
  players: [player],
  bullets: [],
  events: [],
  powerups: [],
  platforms: [{ id: 'floor', x: 0, y: 860, w: 1600, h: 40, one_way: false }],
}
const initial = { seq: 1, input: idle, sentAt: 0 }

it('keeps moving when a snapshot predates the last key press but arrives after it', () => {
  const inputs = [initial, { seq: 2, input: right, sentAt: 100 }]
  const before = predictLocalPlayer(
    { at: 90, snapshot },
    inputs,
    right,
    130,
    260
  )
  const after = predictLocalPlayer(
    { at: 140, snapshot },
    inputs,
    right,
    150,
    260
  )
  expect(before?.x).toBeCloseTo(207.8)
  expect(after?.x).toBeCloseTo(213)
})

it('preserves a short unacknowledged movement after key release', () => {
  const inputs = [
    initial,
    { seq: 2, input: right, sentAt: 100 },
    { seq: 3, input: idle, sentAt: 150 },
  ]
  expect(
    predictLocalPlayer({ at: 180, snapshot }, inputs, idle, 200, 260)
  ).toMatchObject({ x: 213, vx: 0 })
})

it('does not jump again on landing when the jump key is still held', () => {
  const held = [{ seq: 1, input: jump, sentAt: 0 }]
  expect(
    predictLocalPlayer({ at: 1100, snapshot }, held, jump, 1120, 260)
  ).toMatchObject({ y: 825, on_ground: true })
})

it('does not push a player through the opposite side of a decorative boundary wall', () => {
  const left = { ...idle, left: true }
  const edge = {
    ...snapshot,
    players: [{ ...player, x: 55 }],
    platforms: [
      ...snapshot.platforms,
      { id: 'left-wall', x: 0, y: 0, w: 34, h: 900, one_way: false },
    ],
  }
  expect(
    predictLocalPlayer(
      { at: 100, snapshot: edge },
      [initial, { seq: 2, input: left, sentAt: 100 }],
      left,
      150,
      260
    )?.x
  ).toBeCloseTo(42)
})

it('shows a normal movement step in full on the first rendered frame', () => {
  const moving = { ...player, vx: 260, x: 204.16 }
  expect(smoothLocalPlayer(player, moving, 16)?.x).toBeCloseTo(moving.x)
})

it('does not rewind when the first server step acknowledges a delayed key press', () => {
  const inputs = [initial, { seq: 2, input: right, sentAt: 100 }]
  const previous = { at: 200, snapshot }
  const frame = nextBattleFrame(
    previous,
    {
      ...snapshot,
      server_time: 10040,
      ack_seq: 2,
      players: [{ ...player, x: 210.4, vx: 260 }],
    },
    240,
    inputs
  )
  const before = predictLocalPlayer(previous, inputs, right, 240, 260)
  const after = predictLocalPlayer(frame, inputs, right, 240, 260)
  expect(before?.x).toBeCloseTo(236.4)
  expect(after?.x).toBeCloseTo(236.4)
})

it('spaces coalesced remote updates by server ticks instead of packet arrival', () => {
  const first = { at: 100, snapshot }
  const second = nextBattleFrame(
    first,
    { ...snapshot, server_time: 10040, players: [{ ...player, x: 240 }] },
    180,
    []
  )
  const third = nextBattleFrame(
    second,
    { ...snapshot, server_time: 10080, players: [{ ...player, x: 280 }] },
    180,
    []
  )
  const frames = [first, second, third]
  expect(interpolateBattleSnapshot(frames, 180)?.players[0].x).toBeCloseTo(224)
  expect(interpolateBattleSnapshot(frames, 196)?.players[0].x).toBeCloseTo(240)
})

it.each(['waiting', 'ended'])(
  'keeps the server pose while the match is %s',
  (match_phase) => {
    const frame = { at: 100, snapshot: { ...snapshot, match_phase } }
    expect(
      predictLocalPlayer(
        frame,
        [initial, { seq: 2, input: jump, sentAt: 100 }],
        jump,
        120,
        260
      )
    ).toEqual(player)
  }
)

it('keeps the same jump arc when a horizontal key splits a server tick', () => {
  const frame = { at: 100, tickMs: 40, snapshot }
  const inputs = [initial, { seq: 2, input: jump, sentAt: 100 }]
  const diagonal = { ...jump, right: true }
  const split = [...inputs, { seq: 3, input: diagonal, sentAt: 120 }]
  const straight = predictLocalPlayer(frame, inputs, jump, 140, 260)
  const moving = predictLocalPlayer(frame, split, diagonal, 140, 260)
  expect(straight?.y).toBeCloseTo(791.88)
  expect(moving?.y).toBeCloseTo(791.88)
  expect(moving?.x).toBeCloseTo(205.2)
})

it('does not reverse an ascending player when a late correction is slightly below the last frame', () => {
  const rising = { ...player, on_ground: false, y: 700, vy: -600 }
  const correction = { ...rising, y: 702, vy: -610 }
  const rendered = smoothLocalPlayer(rising, correction, 16)
  expect(rendered?.y).toBeLessThan(rising.y)
  expect(rendered?.y).toBeGreaterThan(690)
})

it('plants the feet on the platform on the landing frame instead of easing above it', () => {
  const falling = { ...player, on_ground: false, y: 810, vy: 520 }
  expect(smoothLocalPlayer(falling, player, 16)).toMatchObject({
    y: 825,
    on_ground: true,
  })
})

it('keeps remote players in the air until their interpolated feet reach the ground', () => {
  const falling = { ...player, on_ground: false, y: 805, vy: 500 }
  const frames = [
    { at: 100, tickMs: 40, snapshot: { ...snapshot, players: [falling] } },
    { at: 140, tickMs: 40, snapshot: { ...snapshot, server_time: 10040 } },
  ]
  expect(interpolateBattleSnapshot(frames, 176)?.players[0]).toMatchObject({
    y: 815,
    on_ground: false,
  })
  expect(interpolateBattleSnapshot(frames, 196)?.players[0]).toMatchObject({
    y: 825,
    on_ground: true,
  })
})

it('holds the last predicted altitude when no newer snapshot arrives', () => {
  const frozen = { ...player, on_ground: false, y: 730, vy: -650 }
  expect(smoothLocalPlayer(frozen, frozen, 16)?.y).toBe(frozen.y)
})
