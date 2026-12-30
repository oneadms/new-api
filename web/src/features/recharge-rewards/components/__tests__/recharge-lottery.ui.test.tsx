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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import type { RechargeLotteryPrize, RechargeRewardSelf } from '../../types'
import { RechargeRewardsCard } from '../recharge-rewards-card'

const quota: RechargeLotteryPrize = {
  id: 'credit',
  name: 'Wallet bonus',
  type: 'quota',
  enabled: true,
  min_quota: 500000,
  max_quota: 2500000,
  probability_bps: 2500,
  quantity: 0,
  template_id: '',
}
const pass: RechargeLotteryPrize = {
  ...quota,
  id: 'pass',
  name: 'Fast lane',
  type: 'group_pass',
  quantity: 2,
}

async function openRewards(overrides: Partial<RechargeRewardSelf> = {}) {
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: {} })
  const media = window.matchMedia('(prefers-reduced-motion: reduce)')
  vi.spyOn(window, 'matchMedia').mockReturnValue({ ...media, matches: true })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  const rewards: RechargeRewardSelf = {
    lottery_enabled: true,
    available_draws: 1,
    lottery_prizes: [quota, pass],
    lottery_min_recharge_quota: 5000000,
    lottery_draws_per_recharge: 1,
    recent_draws: [],
    group_pass_enabled: true,
    group_passes: [],
    ...overrides,
  }
  vi.spyOn(api, 'get')
    .mockResolvedValueOnce({ data: { success: true, data: rewards } })
    .mockResolvedValue({
      data: { success: true, data: { ...rewards, available_draws: 0 } },
    })
  const onQuotaAwarded = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <RechargeRewardsCard onQuotaAwarded={onQuotaAwarded} />
      </QueryClientProvider>
    </I18nextProvider>
  )
  const region = await screen.findByRole('region', { name: 'Recharge draw' })
  return { region, onQuotaAwarded, user: userEvent.setup() }
}

it('locks the wheel on Enter and shows the awarded amount and refreshed chances', async () => {
  const { user, region, onQuotaAwarded } = await openRewards()
  let resolveDraw!: (response: { data: unknown }) => void
  const pending = new Promise<{ data: unknown }>((resolve) => {
    resolveDraw = resolve
  })
  const post = vi.spyOn(api, 'post').mockReturnValue(pending)
  const button = within(region).getByRole('button', { name: 'Draw now' })
  button.focus()
  await user.keyboard('{Enter}')
  expect(
    await screen.findByRole('button', { name: 'Spinning…' })
  ).toBeDisabled()
  await user.click(button)
  expect(post).toHaveBeenCalledTimes(1)
  resolveDraw({
    data: {
      success: true,
      data: {
        draw: {
          prize_id: 'credit',
          prize_type: 'quota',
          quota_awarded: 1500000,
        },
      },
    },
  })
  expect(await screen.findByText('You won $3')).toBeVisible()
  expect(screen.getByRole('listitem', { current: true })).toHaveTextContent(
    'Wallet bonus'
  )
  expect(screen.getByText('0 draw chance(s) available')).toBeVisible()
  expect(onQuotaAwarded).toHaveBeenCalledOnce()
  expect(button).toBeDisabled()
})

it('displays the remaining probability and selects no prize when the server returns none', async () => {
  const { user, region, onQuotaAwarded } = await openRewards()
  expect(within(region).getByText('50.00%')).toBeVisible()
  vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, data: { draw: { prize_type: 'none' } } },
  })
  await user.click(within(region).getByRole('button'))
  expect(await screen.findByText('Better luck next time')).toBeVisible()
  expect(screen.getByRole('listitem', { current: true })).toHaveTextContent(
    'No prize'
  )
  expect(onQuotaAwarded).not.toHaveBeenCalled()
})

it('keeps the full prize list scrollable and highlights the exact pass in a grouped pool', async () => {
  const prizes = Array.from({ length: 9 }, (_, i) => ({
    ...quota,
    id: String(i),
    name: 'Long prize '.repeat(9),
    probability_bps: 1000,
  }))
  const { user, region, onQuotaAwarded } = await openRewards({
    lottery_prizes: [...prizes, { ...pass, probability_bps: 1000 }],
  })
  const list = within(region).getByRole('list')
  expect(list).toHaveClass('overflow-y-auto')
  expect(within(list).getAllByRole('listitem')).toHaveLength(10)
  expect(within(list).queryByText('No prize')).not.toBeInTheDocument()
  vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      data: {
        draw: {
          prize_id: 'pass',
          prize_name: 'Fast lane',
          prize_type: 'group_pass',
          group_pass_count: 2,
        },
      },
    },
  })
  await user.click(within(region).getByRole('button'))
  expect(
    await screen.findByRole('listitem', { current: true })
  ).toHaveTextContent('Fast lane')
  expect(within(region).getByRole('status')).toHaveTextContent(
    'You won 2 speed pass(es)'
  )
  expect(onQuotaAwarded).not.toHaveBeenCalled()
})

it('restores the draw action after a rejected draw without announcing a win', async () => {
  const { user, region, onQuotaAwarded } = await openRewards({
    lottery_prizes: [quota],
  })
  vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: false, message: 'Draw rejected' },
  })
  await user.click(within(region).getByRole('button'))
  expect(await screen.findByRole('button', { name: 'Draw now' })).toBeEnabled()
  expect(within(region).getByRole('status')).toBeEmptyDOMElement()
  expect(onQuotaAwarded).not.toHaveBeenCalled()
})

it.each([{ lottery_enabled: false }, { available_draws: 0 }])(
  'disables spinning when %o',
  async (state) => {
    const { region } = await openRewards(state)
    expect(
      within(region).getByRole('button', { name: 'Draw now' })
    ).toBeDisabled()
  }
)

it('shows the empty pool without a draw action when no prizes are configured', async () => {
  const { region } = await openRewards({ lottery_prizes: [] })
  expect(
    within(region).getByText('No prizes are currently available.')
  ).toBeVisible()
  expect(within(region).queryByRole('button')).not.toBeInTheDocument()
})
