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
import { Sparkles, TicketCheck, Trophy } from 'lucide-react'
import { animate, useMotionValue, useReducedMotion } from 'motion/react'
import { useLayoutEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { formatQuota } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useDrawRechargeLottery } from '../hooks'
import type {
  RechargeLotteryDraw,
  RechargeLotteryPrize,
  RechargeRewardSelf,
} from '../types'
import { RechargeLotteryRuleDescription } from './recharge-lottery-rule-description'
import {
  LotteryPrizeIcon,
  RechargeLotteryWheel,
  type WheelSector,
} from './recharge-lottery-wheel'

function formatPrize(
  prize: RechargeLotteryPrize,
  t: (key: string, options?: Record<string, unknown>) => string
) {
  if (prize.type === 'quota') {
    if (prize.min_quota === prize.max_quota) {
      return formatQuota(prize.min_quota)
    }
    return `${formatQuota(prize.min_quota)} – ${formatQuota(prize.max_quota)}`
  }
  return t('{{count}} speed pass(es)', { count: prize.quantity })
}

function landingAngle(wheel: WheelSector[], draw: RechargeLotteryDraw) {
  const index = wheel.findIndex(
    (sector) =>
      sector.type === draw.prize_type &&
      (sector.prizeId === undefined || sector.prizeId === draw.prize_id)
  )
  return index < 0 ? null : -(index * 360) / wheel.length
}

export function RechargeLottery(props: {
  rewards: RechargeRewardSelf
  onQuotaAwarded?: () => Promise<void> | void
}) {
  const { t } = useTranslation()
  const rewards = props.rewards
  const prizes = rewards.lottery_prizes
  const missBps =
    10_000 - prizes.reduce((sum, prize) => sum + prize.probability_bps, 0)
  const outcomes: (RechargeLotteryPrize | null)[] = [...prizes]
  if (missBps > 0 && prizes.length > 0) outcomes.push(null)

  // Keep labels readable for large pools. The list always shows individual odds.
  const grouped = outcomes.length > 8
  const sectors: WheelSector[] = []
  for (const prize of outcomes) {
    if (!prize) {
      sectors.push({ type: 'none', label: t('No prize') })
    } else if (!grouped) {
      sectors.push({ type: prize.type, prizeId: prize.id, label: prize.name })
    } else if (!sectors.some((sector) => sector.type === prize.type)) {
      sectors.push({
        type: prize.type,
        label: prize.type === 'quota' ? t('Quota') : t('Speed pass'),
      })
    }
  }
  const repeats = sectors.length ? Math.floor(8 / sectors.length) : 0
  const wheel = Array.from({ length: repeats }, () => sectors).flat()
  const rotation = useMotionValue(0)
  const reducedMotion = useReducedMotion()
  const drawMutation = useDrawRechargeLottery(async (draw) => {
    const target = landingAngle(wheel, draw)
    if (target === null) return
    if (!reducedMotion) {
      await animate(rotation.get(), 5 * 360 + target, {
        duration: 3.4,
        ease: [0.17, 0.04, 0.1, 1],
        onUpdate: (angle) => rotation.set(angle),
      })
    }
    rotation.set(target)
  })
  const result = drawMutation.data?.draw
  // A refresh can reorder or remove prizes while the draw is in flight.
  const settledAngle = result ? landingAngle(wheel, result) : null
  useLayoutEffect(() => {
    if (settledAngle !== null) rotation.set(settledAngle)
  }, [rotation, settledAngle])

  function handleDraw() {
    drawMutation.mutate(undefined, {
      onSuccess: ({ draw }) => {
        if (draw.prize_type === 'quota') void props.onQuotaAwarded?.()
      },
    })
  }

  return (
    <section aria-labelledby='lottery-heading' className='@container'>
      <div
        className={cn(
          'grid items-center gap-4',
          wheel.length > 0 && '@2xl:grid-cols-2 @2xl:gap-7'
        )}
      >
        <div className='min-w-0 space-y-2 @2xl:self-end'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <h3
              id='lottery-heading'
              className='flex items-center gap-2 text-lg font-semibold'
            >
              <Sparkles className='size-5 text-violet-500' aria-hidden='true' />
              {t('Recharge draw')}
            </h3>
            <Badge className='h-7 bg-violet-100 px-3 text-violet-900 dark:bg-violet-400/20 dark:text-violet-200'>
              <TicketCheck aria-hidden='true' />
              {t('{{count}} draw chance(s) available', {
                count: rewards.available_draws,
              })}
            </Badge>
          </div>
          <RechargeLotteryRuleDescription
            enabled={rewards.lottery_enabled}
            minRechargeQuota={rewards.lottery_min_recharge_quota}
            drawsPerRecharge={rewards.lottery_draws_per_recharge}
          />
        </div>
        <div
          className={cn(
            'min-w-0',
            wheel.length > 0 &&
              'relative @2xl:col-start-1 @2xl:row-span-2 @2xl:row-start-1'
          )}
        >
          {wheel.length > 0 && (
            <RechargeLotteryWheel
              sectors={wheel}
              rotation={rotation}
              showPointer={!result || settledAngle !== null}
              pending={drawMutation.isPending}
              disabled={!rewards.lottery_enabled || rewards.available_draws < 1}
              onDraw={handleDraw}
            />
          )}
          <div
            role='status'
            className={cn(
              'text-center',
              wheel.length > 0 && 'absolute inset-x-3 bottom-2'
            )}
          >
            {result && (
              <DrawResult
                draw={result}
                showName={grouped || settledAngle === null}
              />
            )}
          </div>
        </div>
        <div className='min-w-0 space-y-2 @2xl:self-start'>
          <h4 className='text-muted-foreground text-sm font-medium'>
            {t('Available prizes')}
          </h4>
          <ul className='max-h-72 divide-y overflow-y-auto'>
            {outcomes.map((prize) => {
              const type = prize?.type ?? 'none'
              const selected =
                result?.prize_type === type &&
                (!prize || result.prize_id === prize.id)
              return (
                <li
                  key={prize ? `prize-${prize.id}` : 'miss'}
                  aria-current={selected}
                  className='flex items-center gap-3 px-2 py-2.5 aria-current:bg-violet-500/10'
                >
                  <span
                    className={cn(
                      'grid size-9 shrink-0 place-items-center rounded-xl',
                      {
                        'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300':
                          type === 'quota',
                        'bg-violet-100 text-violet-800 dark:bg-violet-400/15 dark:text-violet-300':
                          type === 'group_pass',
                        'bg-muted text-muted-foreground': type === 'none',
                      }
                    )}
                  >
                    <LotteryPrizeIcon type={type} className='size-5' />
                  </span>
                  <div className='min-w-0 flex-1 wrap-anywhere'>
                    <p className='font-medium'>
                      {prize?.name ?? t('No prize')}
                    </p>
                    {prize && (
                      <p className='text-muted-foreground text-xs'>
                        {formatPrize(prize, t)}
                      </p>
                    )}
                  </div>
                  <span className='text-sm font-medium tabular-nums'>
                    {((prize?.probability_bps ?? missBps) / 100).toFixed(2)}%
                  </span>
                </li>
              )
            })}
          </ul>
          {prizes.length === 0 && (
            <p className='text-muted-foreground py-6 text-center text-sm'>
              {t('No prizes are currently available.')}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

function DrawResult(props: { draw: RechargeLotteryDraw; showName: boolean }) {
  const { t } = useTranslation()
  const draw = props.draw
  let message = t('Better luck next time')
  if (draw.prize_type === 'quota') {
    message = t('You won {{quota}}', { quota: formatQuota(draw.quota_awarded) })
  } else if (draw.prize_type === 'group_pass') {
    message = t('You won {{count}} speed pass(es)', {
      count: draw.group_pass_count,
    })
  }
  return (
    <span className='inline-flex max-w-full items-center gap-2 rounded-2xl bg-indigo-950 px-4 py-2 text-sm font-semibold text-white shadow-md'>
      {draw.prize_type !== 'none' && (
        <Trophy className='size-4 shrink-0 text-amber-300' aria-hidden='true' />
      )}
      <span className='min-w-0 wrap-anywhere'>
        {props.showName && draw.prize_name && (
          <span className='block truncate'>{draw.prize_name}</span>
        )}
        {message}
      </span>
    </span>
  )
}
