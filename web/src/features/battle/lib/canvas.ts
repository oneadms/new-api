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
import capImageUrl from '@/assets/battle/cap.png'

import type {
  BattleBullet,
  BattlePlayer,
  BattlePowerup,
  BattleSnapshot,
} from '../types'
import { drawArena } from './arena'
import { drawFighter, fighterPose, fighterStance } from './fighter'

export type CanvasMetrics = {
  scale: number
  offsetX: number
  offsetY: number
  width: number
  height: number
}

const PLAYER_RADIUS = 18
const MAX_DEVICE_PIXEL_RATIO = 2
const CAP_IMAGE_WIDTH = 93
const CAP_IMAGE_HEIGHT = 62
const CAP_IMAGE_RATIO = CAP_IMAGE_HEIGHT / CAP_IMAGE_WIDTH
const CAP_STACK_GAP = 12
const MAX_RENDERED_STACK_CAPS = 24
const HEAVY_BULLET_COUNT = 12
const HEAVY_STACK_CAP_COUNT = 80

let capImage: HTMLImageElement | null = null

function getCapImage(): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null
  if (!capImage) {
    capImage = new Image()
    capImage.src = capImageUrl
  }
  return capImage
}

export function resizeCanvas(canvas: HTMLCanvasElement): void {
  const rect = canvas.getBoundingClientRect()
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO)
  const width = Math.max(1, Math.floor(rect.width * dpr))
  const height = Math.max(1, Math.floor(rect.height * dpr))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
}

export function getCanvasMetrics(
  canvas: HTMLCanvasElement,
  snapshot: BattleSnapshot | null
): CanvasMetrics {
  const mapWidth = snapshot?.map_width || 1600
  const mapHeight = snapshot?.map_height || 900
  const scale = Math.min(canvas.width / mapWidth, canvas.height / mapHeight)
  const width = mapWidth * scale
  const height = mapHeight * scale
  return {
    scale,
    offsetX: (canvas.width - width) / 2,
    offsetY: (canvas.height - height) / 2,
    width,
    height,
  }
}

export function screenToWorld(
  x: number,
  y: number,
  metrics: CanvasMetrics
): { x: number; y: number } {
  return {
    x: (x - metrics.offsetX) / metrics.scale,
    y: (y - metrics.offsetY) / metrics.scale,
  }
}

export function drawBattleCanvas(
  canvas: HTMLCanvasElement,
  arena: HTMLCanvasElement,
  snapshot: BattleSnapshot | null,
  invalidLabel: string,
  reducedMotion = false,
  localThrow = false
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const metrics = getCanvasMetrics(canvas, snapshot)
  const renderNow = performance.now()
  drawArena(arena, metrics, snapshot?.platforms)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!snapshot) {
    if (!reducedMotion) drawPetals(ctx, renderNow)
    drawLobby(ctx, metrics, reducedMotion ? 0 : renderNow)
    return
  }
  ctx.save()
  ctx.beginPath()
  ctx.rect(metrics.offsetX, metrics.offsetY, metrics.width, metrics.height)
  ctx.clip()

  const bullets = Array.isArray(snapshot.bullets) ? snapshot.bullets : []
  const players = Array.isArray(snapshot.players) ? snapshot.players : []
  const powerups = Array.isArray(snapshot.powerups) ? snapshot.powerups : []
  const stackCapCount = players.reduce(
    (total, player) => total + Math.max(0, Math.floor(player.cap_stack || 0)),
    0
  )
  const heavyScene =
    bullets.length > HEAVY_BULLET_COUNT || stackCapCount > HEAVY_STACK_CAP_COUNT
  if (!heavyScene && !reducedMotion) drawPetals(ctx, renderNow)
  const invalidTargetIds = new Set(
    snapshot.events
      .filter(
        (event) =>
          event.type === 'cap_invalid_insufficient_quota' &&
          snapshot.server_time - event.created_at < 1200 &&
          event.target_user_id
      )
      .map((event) => event.target_user_id)
  )

  powerups.forEach((powerup) =>
    drawPowerup(ctx, powerup, metrics, renderNow, heavyScene)
  )
  // The local throwing gesture starts on keydown; only the server creates caps.
  const throwingPlayerIds = new Set<number>()
  if (
    localThrow &&
    snapshot.match_phase !== 'waiting' &&
    snapshot.match_phase !== 'ended'
  ) {
    throwingPlayerIds.add(snapshot.me)
  }
  for (const bullet of bullets) {
    drawFlyingCap(ctx, bullet, metrics, renderNow, heavyScene)
    if (bullet.owner_id !== snapshot.me && bullet.vy < 0) {
      throwingPlayerIds.add(bullet.owner_id)
    }
  }
  players.forEach((player) => {
    drawPlayer(
      ctx,
      player,
      metrics,
      player.user_id === snapshot.me,
      throwingPlayerIds.has(player.user_id),
      (player.cap_storm_until ?? 0) > snapshot.server_time,
      invalidTargetIds.has(player.user_id) ? invalidLabel : '',
      renderNow,
      heavyScene
    )
  })
  ctx.restore()
}

function drawPetals(ctx: CanvasRenderingContext2D, now: number): void {
  const { width, height } = ctx.canvas
  const unit = Math.min(width / 1600, height / 900)
  ctx.save()
  for (let i = 0; i < 22; i++) {
    const phase = now / 1400 + i * 7
    const x =
      ((i * 0.618 + now / 40000) % 1) * width + Math.sin(phase) * 22 * unit
    const y = ((i * 0.39 + now / (12000 + 300 * i)) % 1) * height
    ctx.fillStyle = i % 2 ? '#fff5ddcf' : '#ff94a9c9'
    ctx.beginPath()
    ctx.ellipse(
      x,
      y,
      7 * unit,
      (1 + Math.abs(Math.cos(phase)) * 2.5) * unit,
      phase,
      0,
      2 * Math.PI
    )
    ctx.fill()
  }
  ctx.restore()
}

function drawLobby(
  ctx: CanvasRenderingContext2D,
  metrics: CanvasMetrics,
  now: number
): void {
  ctx.save()
  ctx.translate(metrics.offsetX, metrics.offsetY)
  ctx.scale(metrics.scale, metrics.scale)
  ctx.shadowColor = '#1c394655'
  ctx.shadowBlur = 14 * metrics.scale
  ctx.shadowOffsetY = 5 * metrics.scale
  drawFighter(ctx, 'throw', 317, 706, 1, 413)
  const head = drawFighter(ctx, 'idle', 1310, 648, -1, 383)
  for (let i = 0; i < 3; i++) {
    drawCapSprite(
      ctx,
      head.x - i * 5,
      head.y - 16 - i * 50,
      233,
      0.09 + i * 0.07,
      1
    )
  }
  const drift = Math.sin(now / 550)
  ctx.lineCap = 'round'
  ctx.strokeStyle = '#fff9d9cf'
  ctx.lineWidth = 10
  ctx.beginPath()
  ctx.moveTo(605, 400)
  ctx.quadraticCurveTo(682, 300, 840, 270 + drift * 12)
  ctx.moveTo(700, 384)
  ctx.quadraticCurveTo(740, 343, 829, 321 + drift * 12)
  ctx.stroke()
  drawCapSprite(ctx, 910, 270 + drift * 12, 284, -0.34 + drift * 0.09, 1)
  ctx.restore()
}

function drawFlyingCap(
  ctx: CanvasRenderingContext2D,
  bullet: BattleBullet,
  metrics: CanvasMetrics,
  now: number,
  heavyScene: boolean
): void {
  const point = toScreen(bullet.x, bullet.y, metrics)
  const isStormCap = bullet.kind === 'cap_storm'
  const spin =
    (now / (isStormCap ? 58 : 95) + hashString(bullet.id)) % (Math.PI * 2)
  const arcTilt = Math.atan2(bullet.vy || 0, bullet.vx || 1) * 0.2

  ctx.save()
  if (!heavyScene) {
    const length = Math.hypot(bullet.vx, bullet.vy) || 1
    const trail = (72 * metrics.scale) / length
    const x = point.x - bullet.vx * trail
    const y = point.y - bullet.vy * trail
    const streak = ctx.createLinearGradient(x, y, point.x, point.y)
    streak.addColorStop(0, 'transparent')
    streak.addColorStop(1, isStormCap ? '#ffb400' : '#00cf84')
    ctx.strokeStyle = streak
    ctx.lineWidth = 13 * metrics.scale
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(point.x, point.y)
    ctx.stroke()
  }
  let shadowColor = 'rgba(34, 197, 94, 0.65)'
  if (heavyScene) {
    shadowColor = 'transparent'
  } else if (isStormCap) {
    shadowColor = 'rgba(250, 204, 21, 0.82)'
  }
  ctx.shadowColor = shadowColor
  ctx.shadowBlur = heavyScene ? 0 : (isStormCap ? 24 : 16) * metrics.scale
  drawCapSprite(
    ctx,
    point.x,
    point.y,
    (isStormCap ? 64 : 54) * metrics.scale,
    spin + arcTilt,
    1
  )
  if (isStormCap) {
    ctx.strokeStyle = 'rgba(187, 247, 208, 0.5)'
    ctx.lineWidth = Math.max(1, 2 * metrics.scale)
    ctx.beginPath()
    ctx.arc(point.x, point.y, 24 * metrics.scale, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

function drawPowerup(
  ctx: CanvasRenderingContext2D,
  powerup: BattlePowerup,
  metrics: CanvasMetrics,
  now: number,
  heavyScene: boolean
): void {
  const point = toScreen(powerup.x, powerup.y, metrics)
  const pulse = 0.5 + Math.sin(now / 220 + hashString(powerup.id)) * 0.5
  const radius = (28 + pulse * 5) * metrics.scale

  ctx.save()
  ctx.shadowColor = heavyScene ? 'transparent' : 'rgba(250, 204, 21, 0.72)'
  ctx.shadowBlur = heavyScene ? 0 : 24 * metrics.scale
  ctx.fillStyle = 'rgba(20, 83, 45, 0.72)'
  ctx.beginPath()
  ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.86)'
  ctx.lineWidth = Math.max(2, 3 * metrics.scale)
  ctx.stroke()
  drawCapSprite(
    ctx,
    point.x,
    point.y - 2 * metrics.scale,
    56 * metrics.scale,
    Math.sin(now / 260) * 0.18,
    1
  )
  ctx.strokeStyle = 'rgba(240, 253, 244, 0.88)'
  ctx.lineWidth = Math.max(1, 2 * metrics.scale)
  ctx.beginPath()
  ctx.moveTo(point.x - 8 * metrics.scale, point.y + 17 * metrics.scale)
  ctx.lineTo(point.x + 2 * metrics.scale, point.y + 2 * metrics.scale)
  ctx.lineTo(point.x - 1 * metrics.scale, point.y + 2 * metrics.scale)
  ctx.lineTo(point.x + 9 * metrics.scale, point.y - 15 * metrics.scale)
  ctx.stroke()
  ctx.restore()
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  player: BattlePlayer,
  metrics: CanvasMetrics,
  local: boolean,
  isThrowing: boolean,
  hasCapStorm: boolean,
  invalidLabel: string,
  now: number,
  heavyScene: boolean
): void {
  const point = toScreen(player.x, player.y, metrics)
  const scale = metrics.scale
  const feet = point.y + 35 * scale
  const capCount = Math.max(0, Math.floor(player.cap_stack))
  const pose = fighterPose(player, isThrowing, now)
  const stance = fighterStance(pose, player.vy)
  ctx.save()
  ctx.globalAlpha = player.alive ? 1 : 0.58
  if (player.on_ground) {
    const radius = PLAYER_RADIUS * scale
    ctx.beginPath()
    ctx.fillStyle = '#101d2e75'
    ctx.ellipse(point.x, feet, radius * 1.4, radius * 0.29, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  if (!heavyScene && (hasCapStorm || local)) {
    ctx.shadowColor = hasCapStorm ? '#ffbc00' : '#05ac76'
    ctx.shadowBlur = 12 * scale
  }
  const head = drawFighter(
    ctx,
    pose,
    point.x,
    feet - stance.lift * scale,
    player.direction,
    stance.height * scale
  )
  ctx.shadowBlur = 0
  drawCapStack(
    ctx,
    head.x,
    head.y - 4 * scale,
    capCount,
    metrics,
    now,
    heavyScene
  )

  // Keep the name and count readable over the roofs and inside the map edges.
  const fontSize = Math.min(metrics.height * 0.045, Math.max(11, 16 * scale))
  ctx.font = `700 ${fontSize}px system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const count = capCount > 0 ? ` ×${capCount}` : ''
  const countWidth = ctx.measureText(count).width
  const nameWidth = Math.min(
    ctx.measureText(player.username).width,
    fontSize * 7
  )
  const width = nameWidth + countWidth + fontSize
  const half = width / 2
  const x = Math.min(
    metrics.offsetX + metrics.width - half,
    Math.max(metrics.offsetX + half, point.x)
  )
  const y = Math.min(
    metrics.offsetY + metrics.height - fontSize * 0.8,
    feet + fontSize
  )
  ctx.fillStyle = local ? '#005940' : '#102334e8'
  ctx.beginPath()
  ctx.roundRect(
    x - half,
    y - fontSize * 0.74,
    width,
    fontSize * 1.48,
    fontSize * 0.42
  )
  ctx.fill()
  if (local) {
    ctx.strokeStyle = '#99ffd2'
    ctx.lineWidth = Math.max(1, 1.7 * scale)
    ctx.stroke()
  }
  ctx.fillStyle = local ? '#dbffb6' : '#fff'
  ctx.fillText(player.username, x - countWidth / 2, y, nameWidth)
  ctx.fillStyle = '#a3ffc7'
  ctx.fillText(count, x + nameWidth / 2, y)
  if (invalidLabel) {
    drawInvalidLabel(ctx, point.x, head.y - 18 * scale, invalidLabel, metrics)
  }
  ctx.restore()
}

function drawInvalidLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  metrics: CanvasMetrics
): void {
  ctx.save()
  ctx.font = `800 ${Math.max(13, 16 * metrics.scale)}px system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.lineWidth = Math.max(3, 4 * metrics.scale)
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.88)'
  ctx.fillStyle = 'rgba(248, 113, 113, 0.98)'
  ctx.strokeText(label, x, y)
  ctx.fillText(label, x, y)
  ctx.restore()
}

function drawCapStack(
  ctx: CanvasRenderingContext2D,
  x: number,
  headY: number,
  capCount: number,
  metrics: CanvasMetrics,
  now: number,
  heavyScene: boolean
): void {
  if (capCount <= 0) return
  const capWidth = 48 * metrics.scale
  const gap = CAP_STACK_GAP * metrics.scale
  const renderedCount = Math.min(capCount, MAX_RENDERED_STACK_CAPS)
  for (let drawIndex = 0; drawIndex < renderedCount; drawIndex += 1) {
    const stackIndex =
      capCount <= MAX_RENDERED_STACK_CAPS
        ? drawIndex
        : Math.round((drawIndex * (capCount - 1)) / (renderedCount - 1))
    const y = headY - stackIndex * gap
    const sway = heavyScene
      ? 0
      : Math.sin((now + stackIndex * 137) / 280) * 1.5 * metrics.scale
    const rotation = heavyScene
      ? -0.1
      : -0.1 + Math.sin((now + stackIndex * 83) / 420) * 0.08
    drawCapSprite(ctx, x + sway, y, capWidth, rotation, 1)
  }
}

function drawCapSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  rotation: number,
  alpha: number
): void {
  const image = getCapImage()
  const height = width * CAP_IMAGE_RATIO

  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rotation)
  ctx.globalAlpha *= alpha

  if (image?.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, -width / 2, -height / 2, width, height)
  } else {
    drawFallbackCap(ctx, width, height)
  }

  ctx.restore()
}

function drawFallbackCap(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  ctx.fillStyle = '#22c55e'
  ctx.beginPath()
  ctx.ellipse(0, height * 0.1, width * 0.44, height * 0.28, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#16a34a'
  ctx.fillRect(-width * 0.28, -height * 0.22, width * 0.56, height * 0.36)
  ctx.fillStyle = 'rgba(240, 253, 244, 0.32)'
  ctx.fillRect(-width * 0.2, -height * 0.18, width * 0.4, height * 0.08)
}

function toScreen(
  x: number,
  y: number,
  metrics: CanvasMetrics
): { x: number; y: number } {
  return {
    x: metrics.offsetX + x * metrics.scale,
    y: metrics.offsetY + y * metrics.scale,
  }
}

function hashString(value: string): number {
  let hash = 0
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) % 997
  }
  return hash
}
