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
import fighterUrl from '@/assets/battle/mischief.webp'

import type { BattlePlayer } from '../types'

// Anchors are local to each 512px cell: use the soles, not the edge of the
// sprite sheet, as the pivot. The outstretched throwing arm shifts the torso.
const poses = {
  idle: { cell: 0, pivot: 249, crown: 313, top: 25, bottom: 475 },
  stride: { cell: 1, pivot: 226, crown: 306, top: 27, bottom: 470 },
  sprint: { cell: 2, pivot: 226, crown: 306, top: 30, bottom: 474 },
  jump: { cell: 3, pivot: 247, crown: 289, top: 18, bottom: 399 },
  fall: { cell: 4, pivot: 205, crown: 245, top: 14, bottom: 483 },
  throw: { cell: 5, pivot: 161, crown: 216, top: 27, bottom: 483 },
}

type Pose = keyof typeof poses
let sheet: HTMLImageElement | undefined

export function fighterPose(
  player: BattlePlayer,
  throwing: boolean,
  now: number
): Pose {
  if (!player.alive) return 'idle'
  if (throwing) return 'throw'
  if (!player.on_ground) return player.vy < 0 ? 'jump' : 'fall'
  if (Math.abs(player.vx) < 1) return 'idle'
  return Math.floor(now / 110) % 2 === 0 ? 'stride' : 'sprint'
}

// The jump sprite is shorter because its knees are tucked, not because its
// head moved. Keep the crown on the trajectory while the legs unfold.
export function fighterStance(
  pose: Pose,
  vy: number
): { height: number; lift: number } {
  let lift = 0
  if (pose === 'jump') lift = 9
  if (pose === 'fall') lift = 9 * Math.max(0, 1 - vy / 220)
  return { height: 72 - lift, lift }
}

// Return the crown in the same coordinates as the feet so the stacked caps
// follow the lean of each pose, even when the fighter turns around.
export function drawFighter(
  ctx: CanvasRenderingContext2D,
  pose: Pose,
  x: number,
  feet: number,
  direction: number,
  height: number
): { x: number; y: number } {
  if (!sheet) {
    sheet = new Image()
    sheet.src = fighterUrl
  }
  const frame = poses[pose]
  const facing = direction < 0 ? -1 : 1
  const scale = height / (frame.bottom - frame.top)
  ctx.save()
  ctx.translate(x, feet)
  ctx.scale(facing * scale, scale)
  if (sheet.complete && sheet.naturalWidth > 0) {
    ctx.drawImage(
      sheet,
      (frame.cell % 3) * 512,
      Math.floor(frame.cell / 3) * 512,
      512,
      512,
      -frame.pivot,
      -frame.bottom,
      512,
      512
    )
  } else {
    ctx.fillStyle = '#fffdf4'
    ctx.strokeStyle = '#172b35'
    ctx.lineWidth = 14
    ctx.beginPath()
    ctx.roundRect(
      -130,
      frame.top - frame.bottom,
      260,
      frame.bottom - frame.top,
      130
    )
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
  return {
    x: x + facing * (frame.crown - frame.pivot) * scale,
    y: feet - height,
  }
}
