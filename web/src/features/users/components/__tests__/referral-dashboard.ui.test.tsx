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
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { it, expect, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import { formatQuota } from '@/lib/format'

import { ReferralDashboard } from '../referral-dashboard'

async function openDashboard() {
  const user = userEvent.setup()
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <ReferralDashboard />
        </TooltipProvider>
      </QueryClientProvider>
    </I18nextProvider>
  )
  await user.click(screen.getByRole('button', { name: 'Referral Program' }))
  return user
}

it('shows earned and available rewards and opens only the selected inviter’s direct users', async () => {
  const stats = { invitees: 1, earned: 5000000, available: 500000 }
  const overview = {
    data: {
      success: true,
      data: {
        ...stats,
        total: 1,
        items: [{ id: 12, username: 'alice', ...stats }],
      },
    },
  }
  const request = vi
    .spyOn(api, 'get')
    .mockResolvedValue(overview)
    .mockResolvedValueOnce(overview)
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          total: 1,
          items: [
            { id: 21, username: 'bob', display_name: 'Bobby', created_at: 0 },
          ],
        },
      },
    })
  const user = await openDashboard()
  const link = await screen.findByRole('button', {
    name: 'Invited Users: alice',
  })
  expect(link).toHaveTextContent('1')
  expect(screen.getAllByText(formatQuota(stats.earned))).toHaveLength(2)
  expect(screen.getAllByText(formatQuota(stats.available))).toHaveLength(2)
  await user.click(link)
  expect(await screen.findByText('Bobby')).toBeVisible()
  expect(screen.getByText('#21')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith(
    '/api/user/referrals',
    expect.objectContaining({
      params: expect.objectContaining({ inviter_id: 12, p: 1 }),
    })
  )
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(await screen.findByText('alice')).toBeVisible()
})

it('offers retry on business failure and shows the empty result after recovery', async () => {
  vi.spyOn(api, 'get')
    .mockResolvedValueOnce({ data: { success: false, message: 'failed' } })
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: { items: [], total: 0, invitees: 0, earned: 0, available: 0 },
      },
    })
  const user = await openDashboard()
  await user.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No users')).toBeVisible()
})

it('starts at the first page when searching from a later page', async () => {
  const stats = { earned: 0, available: 0, invitees: 11 }
  const request = vi
    .spyOn(api, 'get')
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          ...stats,
          total: 11,
          items: [{ username: 'first', id: 1, invitees: 1 }],
        },
      },
    })
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          ...stats,
          total: 11,
          items: [{ username: 'last', id: 11, invitees: 1 }],
        },
      },
    })
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: { ...stats, invitees: 0, total: 0, items: [] },
      },
    })
  const user = await openDashboard()
  await user.click(
    await screen.findByRole('button', { name: 'Go to next page' })
  )
  expect(await screen.findByText('last')).toBeVisible()
  await user.type(screen.getByRole('searchbox'), 'missing{Enter}')
  expect(await screen.findByText('No users')).toBeVisible()
  expect(request).toHaveBeenLastCalledWith('/api/user/referrals', {
    params: expect.objectContaining({ p: 1, keyword: 'missing' }),
  })
})
