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
import backgroundUrl from '@/assets/battle/cloud-temple.webp'

import type { BattlePlatform } from '../types'
import type { CanvasMetrics } from './canvas'

let scenery: HTMLImageElement | undefined
const layers = new WeakMap<
  HTMLCanvasElement,
  {
    width: number
    height: number
    ready: boolean
    metrics: CanvasMetrics
    platforms?: BattlePlatform[]
  }
>()

function samePlatforms(
  previous?: BattlePlatform[],
  current?: BattlePlatform[]
): boolean {
  if (previous === current) return true
  if (!previous || !current || previous.length !== current.length) return false
  return previous.every((p, i) => {
    const next = current[i]
    return (
      p.x === next.x &&
      p.y === next.y &&
      p.w === next.w &&
      p.h === next.h &&
      p.one_way === next.one_way
    )
  })
}

export function drawArena(
  canvas: HTMLCanvasElement,
  metrics: CanvasMetrics,
  platforms: BattlePlatform[] | undefined
): void {
  if (!scenery) {
    scenery = new Image()
    scenery.src = backgroundUrl
  }
  const { width, height } = canvas
  const { offsetX, offsetY, scale } = metrics
  const ready = scenery.complete && scenery.naturalWidth > 0
  // Snapshots allocate new arrays even when the level is unchanged. Keep the
  // scenery on its own canvas so the compositor can reuse the same pixels.
  const last = layers.get(canvas)
  if (
    last &&
    last.width === width &&
    last.height === height &&
    last.ready === ready &&
    last.metrics.scale === scale &&
    last.metrics.offsetX === offsetX &&
    last.metrics.offsetY === offsetY &&
    samePlatforms(last.platforms, platforms)
  ) {
    return
  }
  const layer = canvas.getContext('2d')
  if (!layer) return
  layer.save()
  if (ready) {
    const cover = Math.max(
      width / scenery.naturalWidth,
      height / scenery.naturalHeight
    )
    const w = scenery.naturalWidth * cover
    const h = scenery.naturalHeight * cover
    layer.drawImage(scenery, (width - w) / 2, (height - h) / 2, w, h)
  } else {
    const sky = layer.createLinearGradient(0, 0, 0, height)
    sky.addColorStop(0, '#66bbce')
    sky.addColorStop(0.55, '#ffe8bb')
    sky.addColorStop(1, '#448797')
    layer.fillStyle = sky
    layer.fillRect(0, 0, width, height)
  }
  if (platforms) {
    // Continue the mountains into the letterbox but delineate the playable area.
    layer.fillStyle = '#0e293dcc'
    layer.beginPath()
    layer.rect(0, 0, width, height)
    layer.rect(offsetX, offsetY, metrics.width, metrics.height)
    layer.fill('evenodd')
    layer.translate(offsetX, offsetY)
    layer.scale(scale, scale)
    for (const p of platforms) {
      if (p.h > p.w) drawPillar(layer, p)
    }
    for (const p of platforms) {
      if (p.h <= p.w) drawRoof(layer, p.x, p.y, p.w, p.h, p.one_way)
    }
  } else {
    layer.translate(offsetX, offsetY)
    layer.scale(scale, scale)
    drawRoof(layer, -offsetX / scale, 706, 570 + offsetX / scale, 68, true)
    drawRoof(layer, 1050, 648, 550 + offsetX / scale, 68, true)
    drawLantern(layer, 122, -offsetY / scale, 2.7)
    drawLantern(layer, 1490, -offsetY / scale, 2)
  }
  layer.restore()
  layers.set(canvas, { width, height, ready, metrics, platforms })
}

function drawPillar(ctx: CanvasRenderingContext2D, p: BattlePlatform): void {
  const wood = ctx.createLinearGradient(p.x, 0, p.x + p.w, 0)
  wood.addColorStop(0, '#341f30')
  wood.addColorStop(0.16, '#97413c')
  wood.addColorStop(0.32, '#d26745')
  wood.addColorStop(0.7, '#873039')
  wood.addColorStop(1, '#321e31')
  ctx.fillStyle = wood
  ctx.fillRect(p.x, p.y, p.w, p.h)
  for (let y = p.y; y < p.y + p.h; y += 165) {
    ctx.fillStyle = '#183747'
    ctx.fillRect(p.x, y, p.w, Math.min(18, p.y + p.h - y))
    ctx.fillStyle = '#f9c56a'
    ctx.fillRect(p.x, y, p.w, Math.min(3, p.y + p.h - y))
    if (y + 16 < p.y + p.h) ctx.fillRect(p.x, y + 13, p.w, 3)
  }
}

// Glazed bricks sit flush with the collision plane. Scale the tile courses and
// brackets with the surface thickness rather than stretching a partial brick.
function drawRoof(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  floating: boolean
): void {
  if (width <= 0 || height <= 0) return
  ctx.save()
  ctx.translate(x, y)
  const scale = height / 30
  ctx.scale(scale, scale)
  const w = width / scale
  ctx.fillStyle = '#153244'
  ctx.beginPath()
  ctx.roundRect(0, 0, w, 30, floating ? 5 : 0)
  ctx.fill()
  ctx.fillStyle = floating ? '#974038' : '#355061'
  ctx.fillRect(5, 16, Math.max(0, w - 10), 10)
  ctx.fillStyle = '#ffc66a'
  ctx.fillRect(3, 16, Math.max(0, w - 6), 2)
  const count = Math.max(1, Math.round(w / 24))
  const tile = w / count
  const glaze = ctx.createLinearGradient(0, 0, 0, 15)
  glaze.addColorStop(0, '#fff1a6')
  glaze.addColorStop(0.22, '#78e5cd')
  glaze.addColorStop(0.54, '#24938c')
  glaze.addColorStop(1, '#125464')
  ctx.fillStyle = glaze
  for (let i = 0; i < count; i++) {
    ctx.beginPath()
    ctx.roundRect(i * tile + 0.6, 0, Math.max(1, tile - 1.2), 14, [2, 2, 6, 6])
    ctx.fill()
  }
  if (floating && w > 48) {
    for (const end of [14, w - 14]) {
      ctx.fillStyle = '#522e30'
      ctx.fillRect(end - 7, 15, 14, 15)
      ctx.fillStyle = '#ffcc69'
      ctx.fillRect(end - 4, 15, 8, 13)
      ctx.fillStyle = '#df7742'
      ctx.fillRect(end - 2, 18, 4, 7)
    }
    if (w > 225) drawLantern(ctx, w - 24, 30, 1)
  }
  ctx.restore()
}

function drawLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size, size)
  ctx.fillStyle = '#592634'
  ctx.fillRect(-1, 0, 2, 10)
  ctx.fillRect(-7, 8, 14, 28)
  ctx.fillStyle = '#ef932f'
  ctx.fillRect(-2, 36, 4, 10)
  ctx.fillStyle = '#aa2430'
  ctx.beginPath()
  ctx.ellipse(0, 22, 13, 12, 0, 0, 2 * Math.PI)
  ctx.fill()
  ctx.fillStyle = '#ff5941'
  ctx.beginPath()
  ctx.ellipse(0, 22, 8, 12, 0, 0, 2 * Math.PI)
  ctx.fill()
  ctx.fillStyle = '#ffdf72'
  ctx.fillRect(-7, 9, 14, 2)
  ctx.fillRect(-7, 33, 14, 2)
  ctx.restore()
}
