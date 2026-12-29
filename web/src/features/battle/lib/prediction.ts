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
import type {
  BattleBullet,
  BattleInput,
  BattlePlatform,
  BattlePlayer,
  BattleSnapshot,
} from '../types'

export type BattleSnapshotFrame = {
  at: number
  tickMs?: number
  leadMs?: number
  snapshot: BattleSnapshot
}

export type BattleInputFrame = {
  seq: number
  input: BattleInput
  sentAt: number
}

const maxPredictionMs = 160
const maxInputLeadMs = 250
const defaultTickMs = 1000 / 30
const maxInputHistoryMs = 2000
const maxInputHistoryItems = 120
const correctionSnapDistance = 360
const correctionSmoothingMs = 55
const playerWidth = 46
const playerHeight = 70
const gravity = 1800
const jumpVelocity = -900
const maxFallSpeed = 1080
const fastFallAcceleration = 900

export function cloneBattleInput(input: BattleInput): BattleInput {
  return {
    up: input.up,
    down: input.down,
    left: input.left,
    right: input.right,
    shoot: input.shoot,
    jump: input.jump,
    aim_x: input.aim_x,
    aim_y: input.aim_y,
  }
}

export function trimBattleInputHistory(
  history: BattleInputFrame[],
  now: number,
  ackSeq: number
): BattleInputFrame[] {
  const recent = history.filter(
    (entry) => now - entry.sentAt <= maxInputHistoryMs || entry.seq >= ackSeq
  )
  if (recent.length <= maxInputHistoryItems) return recent
  return recent.slice(-maxInputHistoryItems)
}

// Map the server tick clock to performance.now(). A burst of packets should
// keep its original tick spacing instead of playing several steps at once.
export function nextBattleFrame(
  previous: BattleSnapshotFrame | null,
  snapshot: BattleSnapshot,
  arrivedAt: number,
  inputs: BattleInputFrame[]
): BattleSnapshotFrame {
  const elapsed = previous
    ? snapshot.server_time - previous.snapshot.server_time
    : 0
  const continuous =
    previous &&
    elapsed > 0 &&
    elapsed <= maxPredictionMs &&
    previous.snapshot.match_phase === snapshot.match_phase
  const tickMs = continuous ? clamp(elapsed, 1000 / 60, 100) : defaultTickMs
  // Recover gradually if the baseline network delay rises permanently.
  const at = continuous
    ? clamp(previous.at + elapsed + 0.5, arrivedAt - maxPredictionMs, arrivedAt)
    : arrivedAt
  let leadMs = continuous ? previous.leadMs : undefined
  if (snapshot.ack_seq > (previous?.snapshot.ack_seq ?? 0)) {
    const ack = inputs.find((entry) => entry.seq === snapshot.ack_seq)
    if (ack) {
      // The first packet acknowledging a command already includes one physics step.
      const sample = clamp(at - ack.sentAt - tickMs, 0, maxInputLeadMs)
      leadMs = leadMs === undefined ? sample : lerp(leadMs, sample, 0.2)
    }
  }
  return { at, tickMs, leadMs, snapshot }
}

export function interpolateBattleSnapshot(
  frames: BattleSnapshotFrame[],
  now: number
): BattleSnapshot | null {
  const latest = frames.at(-1)
  if (!latest) return null
  // Keep one tick and a render frame of headroom for remote players and caps.
  const delay = (latest.tickMs ?? defaultTickMs) + 16
  const renderAt = latest.snapshot.server_time + (now - latest.at) - delay
  if (renderAt >= latest.snapshot.server_time) return latest.snapshot
  for (let index = frames.length - 2; index >= 0; index--) {
    const previous = frames[index].snapshot
    if (previous.server_time > renderAt) continue
    const next = frames[index + 1].snapshot
    const span = next.server_time - previous.server_time
    if (
      span <= 0 ||
      span > maxPredictionMs ||
      previous.match_phase !== next.match_phase
    ) {
      return next
    }
    return interpolateSnapshot(
      previous,
      next,
      (renderAt - previous.server_time) / span
    )
  }
  return frames[0].snapshot
}

export function predictLocalPlayer(
  frame: BattleSnapshotFrame | null,
  inputHistory: BattleInputFrame[],
  currentInput: BattleInput,
  now: number,
  playerSpeed: number
): BattlePlayer | null {
  if (!frame || playerSpeed <= 0) return null
  const snapshot = frame.snapshot

  const authoritative = snapshot.players.find(
    (player) => player.user_id === snapshot.me
  )
  if (!authoritative || !authoritative.alive) return authoritative ?? null

  if (snapshot.match_phase === 'waiting' || snapshot.match_phase === 'ended') {
    return authoritative
  }
  const predicted = { ...authoritative }
  const cappedNow = Math.min(now, frame.at + maxPredictionMs)
  const tickMs = Math.max(1, frame.tickMs ?? defaultTickMs)
  // Inputs are appended in sequence order. Replay even the ones sent before
  // receipt of this packet: until ack_seq catches up they are not in its pose.
  let index = 0
  while (
    index < inputHistory.length &&
    inputHistory[index].seq <= snapshot.ack_seq
  ) {
    index++
  }
  const pending = inputHistory[index]
  let cursor = Math.max(
    frame.at - maxInputLeadMs,
    Math.min(frame.at - (frame.leadMs ?? 0), pending?.sentAt ?? frame.at)
  )
  let active = inputHistory[index - 1]?.input ?? currentInput
  let jumpHeld = index > 0 && (active.jump || active.up)
  if (!index && pending) cursor = Math.max(cursor, pending.sentAt)
  while (cursor < cappedNow) {
    while (
      index < inputHistory.length &&
      inputHistory[index].sentAt <= cursor
    ) {
      active = inputHistory[index++].input
    }
    const end = Math.min(
      cursor + tickMs,
      cappedNow,
      inputHistory[index]?.sentAt ?? Infinity
    )
    movePlayer(
      predicted,
      active,
      !jumpHeld && (active.jump || active.up),
      (end - cursor) / 1000,
      tickMs / 1000,
      playerSpeed,
      snapshot.map_width,
      snapshot.map_height,
      snapshot.platforms
    )
    jumpHeld = active.jump || active.up
    cursor = end
  }

  return predicted
}

export function mergeLocalPlayer(
  snapshot: BattleSnapshot | null,
  player: BattlePlayer | null
): BattleSnapshot | null {
  if (!snapshot || !player) return snapshot
  return {
    ...snapshot,
    players: snapshot.players.map((item) =>
      item.user_id === player.user_id ? player : item
    ),
  }
}

export function smoothLocalPlayer(
  previous: BattlePlayer | null,
  target: BattlePlayer | null,
  dtMs: number,
  tickMs = defaultTickMs
): BattlePlayer | null {
  if (!target) return null
  if (
    !previous ||
    previous.user_id !== target.user_id ||
    previous.alive !== target.alive
  ) {
    return target
  }

  const dx = target.x - previous.x
  const dy = target.y - previous.y
  if (dtMs >= maxPredictionMs || Math.hypot(dx, dy) > correctionSnapDistance) {
    return target
  }

  // Follow ordinary motion immediately; ease only the extra displacement
  // from network corrections, not the player's own movement every frame.
  const dt = Math.max(dtMs, 0) / 1000
  const travelX = Math.abs(target.vx) * dt
  const residual = Math.exp(-Math.max(dtMs, 0) / correctionSmoothingMs)
  let y = target.y
  if (
    !previous.on_ground &&
    !target.on_ground &&
    target.y > playerHeight / 2 &&
    previous.vy !== target.vy
  ) {
    // Continue the arc while absorbing a timing correction. Following the sign
    // of dy instead would briefly reverse a jump on a late acknowledgement.
    const velocity = (previous.vy + target.vy + (gravity * tickMs) / 1000) / 2
    const travel = Math.min(velocity, maxFallSpeed) * dt
    y = lerp(previous.y + travel, target.y, 1 - residual)
    y = Math.max(playerHeight / 2, y)
  }
  return {
    ...target,
    x: target.x - (dx - clamp(dx, -travelX, travelX)) * residual,
    y,
  }
}

function interpolateSnapshot(
  previous: BattleSnapshot,
  next: BattleSnapshot,
  progress: number
): BattleSnapshot {
  return {
    ...next,
    server_time: Math.round(
      lerp(previous.server_time, next.server_time, progress)
    ),
    players: interpolatePlayers(previous.players, next.players, progress),
    bullets: interpolateBullets(previous.bullets, next.bullets, progress),
  }
}

function interpolatePlayers(
  previous: BattlePlayer[],
  next: BattlePlayer[],
  progress: number
): BattlePlayer[] {
  const previousById = new Map(
    previous.map((player) => [player.user_id, player])
  )
  return next.map((player) => {
    const before = previousById.get(player.user_id)
    if (!before || before.alive !== player.alive) return player
    if (progress === 0) return before
    const landing = !before.on_ground && player.on_ground && progress < 1
    return {
      ...player,
      on_ground: player.on_ground && !landing,
      vy: landing ? before.vy : lerp(before.vy, player.vy, progress),
      x: lerp(before.x, player.x, progress),
      y: lerp(before.y, player.y, progress),
    }
  })
}

function interpolateBullets(
  previous: BattleBullet[],
  next: BattleBullet[],
  progress: number
): BattleBullet[] {
  const previousById = new Map(previous.map((bullet) => [bullet.id, bullet]))
  return next.map((bullet) => {
    const before = previousById.get(bullet.id)
    if (!before) return bullet
    return {
      ...bullet,
      x: lerp(before.x, bullet.x, progress),
      y: lerp(before.y, bullet.y, progress),
    }
  })
}

function movePlayer(
  player: BattlePlayer,
  input: BattleInput,
  jumpPressed: boolean,
  dt: number,
  tick: number,
  playerSpeed: number,
  mapWidth: number,
  mapHeight: number,
  platforms: BattlePlatform[]
): void {
  if (dt <= 0) return

  const moveX = numberFromBoolean(input.right) - numberFromBoolean(input.left)
  if (moveX < 0) player.direction = -1
  if (moveX > 0) player.direction = 1
  player.vx = moveX * playerSpeed
  player.x = clamp(
    player.x + player.vx * dt,
    playerWidth / 2,
    mapWidth - playerWidth / 2
  )
  resolveHorizontal(player, platforms, mapWidth)

  if (jumpPressed && player.on_ground) {
    player.vy = jumpVelocity
    player.on_ground = false
  }
  if (
    input.down &&
    player.on_ground &&
    isStandingOnOneWayPlatform(player, platforms)
  ) {
    player.y += 2
    player.vy = Math.max(player.vy, playerSpeed)
    player.on_ground = false
  }

  const acceleration = gravity + (input.down ? fastFallAcceleration : 0)
  const oldY = player.y
  // The server advances by (vy + a * tick) * tick. Use the parabola through
  // those same tick positions, even when a key event splits a tick in two.
  const velocity = player.vy + (acceleration * (dt + tick)) / 2
  player.y += Math.min(velocity, maxFallSpeed) * dt
  player.vy = Math.min(player.vy + acceleration * dt, maxFallSpeed)
  resolveVertical(player, oldY, input, platforms, mapHeight)
}

function resolveHorizontal(
  player: BattlePlayer,
  platforms: BattlePlatform[],
  mapWidth: number
): void {
  if (player.vx === 0) return
  for (const platform of platforms) {
    if (
      platform.one_way ||
      platform.id === 'left-wall' ||
      platform.id === 'right-wall'
    ) {
      continue
    }
    if (
      !rectsOverlap(
        playerLeft(player),
        playerTop(player),
        playerWidth,
        playerHeight,
        platform.x,
        platform.y,
        platform.w,
        platform.h
      )
    ) {
      continue
    }
    player.x =
      player.vx > 0
        ? platform.x - playerWidth / 2
        : platform.x + platform.w + playerWidth / 2
    player.vx = 0
  }
  player.x = clamp(player.x, playerWidth / 2, mapWidth - playerWidth / 2)
}

function resolveVertical(
  player: BattlePlayer,
  oldY: number,
  input: BattleInput,
  platforms: BattlePlatform[],
  mapHeight: number
): void {
  const oldTop = oldY - playerHeight / 2
  const oldBottom = oldY + playerHeight / 2
  const newTop = playerTop(player)
  const newBottom = playerBottom(player)
  player.on_ground = false

  for (const platform of platforms) {
    if (
      playerRight(player) <= platform.x ||
      playerLeft(player) >= platform.x + platform.w
    ) {
      continue
    }
    if (player.vy >= 0) {
      if (input.down && platform.one_way) continue
      if (oldBottom <= platform.y && newBottom >= platform.y) {
        player.y = platform.y - playerHeight / 2
        player.vy = 0
        player.on_ground = true
        break
      }
      continue
    }
    if (platform.one_way) continue
    if (
      oldTop >= platform.y + platform.h &&
      newTop <= platform.y + platform.h
    ) {
      player.y = platform.y + platform.h + playerHeight / 2
      player.vy = 0
      break
    }
  }

  if (playerTop(player) < 0) {
    player.y = playerHeight / 2
    player.vy = 0
  }
  if (playerBottom(player) > mapHeight) {
    player.y = mapHeight - playerHeight / 2
    player.vy = 0
    player.on_ground = true
  }
}

function isStandingOnOneWayPlatform(
  player: BattlePlayer,
  platforms: BattlePlatform[]
): boolean {
  const platform = standingPlatform(player, platforms)
  return Boolean(platform?.one_way)
}

function standingPlatform(
  player: BattlePlayer,
  platforms: BattlePlatform[]
): BattlePlatform | null {
  const tolerance = 3
  const bottom = playerBottom(player)
  for (const platform of platforms) {
    if (
      playerRight(player) <= platform.x ||
      playerLeft(player) >= platform.x + platform.w
    ) {
      continue
    }
    if (Math.abs(bottom - platform.y) <= tolerance) {
      return platform
    }
  }
  return null
}

function playerLeft(player: BattlePlayer): number {
  return player.x - playerWidth / 2
}

function playerRight(player: BattlePlayer): number {
  return player.x + playerWidth / 2
}

function playerTop(player: BattlePlayer): number {
  return player.y - playerHeight / 2
}

function playerBottom(player: BattlePlayer): number {
  return player.y + playerHeight / 2
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by
}

function numberFromBoolean(value: boolean): number {
  return value ? 1 : 0
}

function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
