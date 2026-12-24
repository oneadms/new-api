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
import { useEffect, useRef } from 'react'

import { isChristmasSeason } from '@/lib/holiday-season'
import { useThemeColor } from '@/lib/theme-color'

type Snowflake = {
  x: number
  y: number
  radius: number
  fallSpeed: number
  drift: number
  phase: number
  opacity: number
}

const FLAKE_COUNT = 70
const MIN_RADIUS = 0.8
const MAX_RADIUS = 2.6
const BASE_FALL_SPEED = 18
const MAX_EXTRA_FALL_SPEED = 34
const MAX_DRIFT = 14
const SWAY_HZ = 0.28
const WRAP_MARGIN = 8
// Flake tone = 30% of the theme foreground mixed into a transparent layer.
// Pure white is invisible on light surfaces (≈1.06:1) and a hard-coded colour
// clashes with non-default theme presets, so derive it from the active theme.
const FLAKE_FOREGROUND_RATIO = 0.3

/** Deterministic per mount, so the first frame never depends on Math.random. */
function createSeededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function createFlakes(width: number, height: number): Snowflake[] {
  const random = createSeededRandom(20261225)
  return Array.from({ length: FLAKE_COUNT }, () => {
    const radius = MIN_RADIUS + random() * (MAX_RADIUS - MIN_RADIUS)
    return {
      x: random() * width,
      y: random() * height,
      radius,
      // Bigger flakes fall faster and sway more, as they do outdoors.
      fallSpeed: BASE_FALL_SPEED + random() * MAX_EXTRA_FALL_SPEED + radius * 6,
      drift: MAX_DRIFT * (0.3 + random() * 0.7),
      phase: random() * Math.PI * 2,
      opacity: 0.35 + random() * 0.5,
    }
  })
}

function drawFlakes(
  ctx: CanvasRenderingContext2D,
  flakes: Snowflake[],
  width: number,
  height: number,
  timeSeconds: number,
  color: string | undefined
) {
  ctx.clearRect(0, 0, width, height)
  if (!color) return
  ctx.fillStyle = color
  ctx.globalAlpha = FLAKE_FOREGROUND_RATIO
  const wrapHeight = height + WRAP_MARGIN * 2
  for (const flake of flakes) {
    const y =
      ((flake.y + flake.fallSpeed * timeSeconds) % wrapHeight) - WRAP_MARGIN
    const sway =
      Math.sin(timeSeconds * SWAY_HZ * Math.PI * 2 + flake.phase) * flake.drift
    ctx.beginPath()
    ctx.arc(flake.x + sway, y, flake.radius, 0, Math.PI * 2)
    ctx.globalAlpha = FLAKE_FOREGROUND_RATIO * flake.opacity
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

/**
 * Lightweight snowfall overlay. Renders nothing outside the Christmas window or
 * when the visitor asks for less motion, and never intercepts pointer events.
 */
export function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const isActive = isChristmasSeason()
  const foreground = useThemeColor('--foreground')

  useEffect(() => {
    if (!isActive) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let flakes: Snowflake[] = []
    let lastPixelWidth = 0
    let lastPixelHeight = 0

    const resize = () => {
      const width = window.innerWidth
      const height = window.innerHeight
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      // Resizing a canvas clears it and resets its transform, so only do it
      // when this effect's size actually changed; a same-size resize keeps the
      // pattern. Compare against the last size *this effect* laid out rather
      // than the canvas attribute, which a previous mount may already have set.
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(height * ratio)
      if (lastPixelWidth === pixelWidth && lastPixelHeight === pixelHeight) {
        return
      }
      lastPixelWidth = pixelWidth
      lastPixelHeight = pixelHeight
      canvas.width = pixelWidth
      canvas.height = pixelHeight
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      flakes = createFlakes(width, height)
    }

    const render = (timestamp: number) => {
      drawFlakes(
        ctx,
        flakes,
        window.innerWidth,
        window.innerHeight,
        timestamp / 1000,
        foreground
      )
      frame = window.requestAnimationFrame(render)
    }

    const stop = () => window.cancelAnimationFrame(frame)

    // Reduced motion: paint one still frame instead of animating continuously.
    const syncMotionPreference = () => {
      stop()
      resize()
      if (reducedMotion.matches) {
        drawFlakes(
          ctx,
          flakes,
          window.innerWidth,
          window.innerHeight,
          0,
          foreground
        )
        return
      }
      frame = window.requestAnimationFrame(render)
    }

    syncMotionPreference()
    window.addEventListener('resize', syncMotionPreference)
    reducedMotion.addEventListener('change', syncMotionPreference)

    return () => {
      stop()
      window.removeEventListener('resize', syncMotionPreference)
      reducedMotion.removeEventListener('change', syncMotionPreference)
    }
  }, [foreground, isActive])

  if (!isActive) return null

  return (
    <canvas
      ref={canvasRef}
      aria-hidden='true'
      className='pointer-events-none fixed inset-0 z-30 h-full w-full'
    />
  )
}
