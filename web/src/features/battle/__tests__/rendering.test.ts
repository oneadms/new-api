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
import { expect, it, vi } from 'vitest'

import { getCanvasMetrics, resizeCanvas } from '../lib/canvas'
import { fighterPose, fighterStance } from '../lib/fighter'
import type { BattlePlayer } from '../types'

const player: BattlePlayer = {
  user_id: 1,
  username: 'Player',
  alive: true,
  direction: 1,
  x: 200,
  y: 500,
  vx: 0,
  vy: 0,
  on_ground: true,
  cap_stack: 0,
  round_gain: 0,
  round_loss: 0,
}

it('keeps the full 16:9 arena undistorted on short mobile canvases', () => {
  const canvas = document.createElement('canvas')
  vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1)
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 352, 198)
  )
  resizeCanvas(canvas)
  expect(canvas.height).toBe(198)
  expect(getCanvasMetrics(canvas, null)).toMatchObject({
    width: 352,
    height: 198,
    offsetX: 0,
    offsetY: 0,
  })
})

it('changes from standing to running strides and back to standing when movement stops', () => {
  const running = { ...player, vx: -260 }
  expect(fighterPose(player, false, 0)).toBe('idle')
  expect(fighterPose(running, false, 0)).not.toBe(
    fighterPose(running, false, 120)
  )
  expect(fighterPose(player, false, 120)).toBe('idle')
})

it('shows the throwing pose in midair and resumes falling after release', () => {
  const air = { ...player, on_ground: false, vy: -500 }
  expect(fighterPose(air, false, 0)).toBe('jump')
  expect(fighterPose(air, true, 0)).toBe('throw')
  expect(fighterPose({ ...air, vy: 200 }, false, 0)).toBe('fall')
})

it('keeps the cap stack at the same height when tucked legs extend at the apex', () => {
  const rising = fighterStance('jump', -10)
  const apex = fighterStance('fall', 0)
  const descending = fighterStance('fall', 110)
  const landed = fighterStance('idle', 0)
  expect(rising.lift).toBeGreaterThan(0)
  expect(apex.lift).toEqual(rising.lift)
  expect(descending.lift).toBeLessThan(apex.lift)
  expect(descending.lift).toBeGreaterThan(0)
  expect(landed.lift).toBe(0)
  for (const stance of [rising, apex, descending]) {
    expect(stance.height + stance.lift).toBe(landed.height)
  }
})
