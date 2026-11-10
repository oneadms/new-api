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
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { SettingsPageProvider } from '../../components/settings-page-context'
import { QuotaSettingsSection } from '../quota-settings-section'

type FixtureProps = {
  percent?: number
  complianceConfirmed?: boolean
}

function Fixture(props: FixtureProps) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <>
      <div ref={setContainer} />
      <SettingsPageProvider actionsContainer={container}>
        <QuotaSettingsSection
          complianceConfirmed={props.complianceConfirmed}
          defaultValues={{
            QuotaForNewUser: 0,
            QuotaForInviter: 0,
            QuotaForInvitee: 0,
            TopUpReferralRewardPercent: props.percent ?? 0,
            TopUpLink: '',
            quota_setting: {
              enable_free_model_pre_consume: true,
              trust_quota_usd: 10,
              pre_consume_multiplier: 1,
            },
          }}
        />
      </SettingsPageProvider>
    </>
  )
}

let client: QueryClient

async function renderSettings(props: FixtureProps = {}) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <Fixture {...props} /> }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  return screen.findByRole('spinbutton', {
    name: 'Top-up referral reward (%)',
  })
}

beforeEach(() => {
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
})

afterEach(() => client?.clear())

test.each(['0.01', '0.29', '12.34', '100'])(
  'entering referral percentage %s saves the exact numeric percentage',
  async (value) => {
    const user = userEvent.setup()
    const input = await renderSettings()
    expect(input).toHaveValue(0)
    await user.clear(input)
    await user.type(input, value)
    await user.tab()
    expect(input).toHaveValue(Number(value))
    expect(input).toBeValid()
    await user.click(screen.getByRole('button', { name: 'Save Changes' }))
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/api/option/', {
        key: 'TopUpReferralRewardPercent',
        value: Number(value),
      })
    )
    expect(api.put).toHaveBeenCalledTimes(1)
  }
)

test.each(['', '-0.01', '100.01', '1.234'])(
  'invalid referral percentage "%s" shows an accessible field error and prevents saving',
  async (value) => {
    const input = await renderSettings()
    fireEvent.change(input, { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'))
    expect(input).toHaveAccessibleDescription(
      /Top-up referral reward percentage must be between 0 and 100, with at most 2 decimal places/
    )
    expect(api.put).not.toHaveBeenCalled()
  }
)

test('saving a nonzero referral percentage before compliance confirmation shows the existing compliance message', async () => {
  const input = await renderSettings({ complianceConfirmed: false })
  fireEvent.change(input, { target: { value: '5' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() => expect(input).toHaveAttribute('aria-invalid', 'true'))
  expect(input).toHaveAccessibleDescription(
    /Non-zero invitation rewards require compliance confirmation in Payment Gateway settings\./
  )
  expect(api.put).not.toHaveBeenCalled()
})

test('setting an enabled referral percentage to zero saves even before compliance confirmation', async () => {
  const input = await renderSettings({ percent: 5, complianceConfirmed: false })
  fireEvent.change(input, { target: { value: '0' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith('/api/option/', {
      key: 'TopUpReferralRewardPercent',
      value: 0,
    })
  )
  expect(input).toHaveAttribute('aria-invalid', 'false')
})

test('editing the registration inviter reward still saves its existing setting', async () => {
  await renderSettings()
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Inviter Reward' }), {
    target: { value: '500000' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith('/api/option/', {
      key: 'QuotaForInviter',
      value: 500000,
    })
  )
  expect(api.put).toHaveBeenCalledTimes(1)
})
