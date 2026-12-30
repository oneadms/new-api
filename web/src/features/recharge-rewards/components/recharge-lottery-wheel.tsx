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
import { Clover, Coins, Gift, Ticket } from 'lucide-react'
import { motion, useTransform, type MotionValue } from 'motion/react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

import '@/styles/recharge-lottery.css'

import type { RechargeLotteryDraw } from '../types'

export type WheelSector = {
  type: RechargeLotteryDraw['prize_type']
  label: string
  prizeId?: string
}

const prizeIcons = { quota: Coins, group_pass: Ticket, none: Clover }

export function LotteryPrizeIcon(props: {
  type: WheelSector['type']
  className: string
}) {
  const Icon = prizeIcons[props.type]
  return (
    <Icon aria-hidden='true' className={props.className} strokeWidth={2.25} />
  )
}

export function RechargeLotteryWheel(props: {
  sectors: WheelSector[]
  rotation: MotionValue<number>
  disabled: boolean
  pending: boolean
  showPointer: boolean
  onDraw: () => void
}) {
  const { t } = useTranslation()
  const upright = useTransform(props.rotation, (angle) => -angle)
  const step = 360 / props.sectors.length
  const colors = props.sectors.map((_, index) => {
    let color = index % 2 === 0 ? '#fff9ed' : '#6946cc'
    if (index % 2 === 0 && index === props.sectors.length - 1) color = '#ffdb88'
    return `${color} ${index * step}deg ${(index + 1) * step}deg`
  })

  return (
    <div className='lottery-stage'>
      <div className='lottery-wheel'>
        <div className='lottery-rim' aria-hidden='true'>
          {Array.from({ length: 24 }, (_, index) => (
            <span key={index} style={{ rotate: `${index * 15}deg` }} />
          ))}
        </div>
        <motion.div
          aria-hidden='true'
          className='lottery-disc'
          style={{
            rotate: props.rotation,
            backgroundImage: `conic-gradient(from ${-step / 2}deg, ${colors.join(', ')})`,
          }}
        >
          {props.sectors.map((sector, index) => {
            const radians = (index * step * Math.PI) / 180
            return (
              <motion.div
                key={radians}
                className={cn(
                  'absolute grid w-[22%] -translate-1/2 justify-items-center gap-[1cqw] text-center',
                  index % 2 === 0 ? 'text-indigo-950' : 'text-white'
                )}
                style={{
                  left: `${50 + 33 * Math.sin(radians)}%`,
                  top: `${50 - 33 * Math.cos(radians)}%`,
                  rotate: upright,
                }}
              >
                <LotteryPrizeIcon
                  type={sector.type}
                  className='size-[7.5cqw]'
                />
                <span className='max-w-full truncate text-[3.65cqw] leading-tight font-bold'>
                  {sector.label}
                </span>
              </motion.div>
            )
          })}
        </motion.div>
        {props.showPointer && (
          <div className='lottery-pointer' aria-hidden='true' />
        )}
        <Button
          type='button'
          className='lottery-draw focus-visible:ring-4 focus-visible:ring-sky-400'
          onClick={props.onDraw}
          disabled={props.disabled || props.pending}
          aria-busy={props.pending}
        >
          {props.pending ? (
            <Spinner
              aria-hidden='true'
              className='size-[7cqw] motion-reduce:animate-none'
            />
          ) : (
            <Gift aria-hidden='true' className='size-[7cqw]' />
          )}
          {props.pending ? t('Spinning…') : t('Draw now')}
        </Button>
      </div>
    </div>
  )
}
