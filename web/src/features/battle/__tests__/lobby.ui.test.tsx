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

import { Battle } from '..'

async function openLobby(quota: number) {
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: { enabled: true, quota } },
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <Battle />
      </QueryClientProvider>
    </I18nextProvider>
  )
  await screen.findByText('Enabled')
}

it('keeps the arena visible with one join action and keyboard access to the full rules', async () => {
  const user = userEvent.setup()
  await openLobby(500000)
  expect(screen.getByRole('img', { name: 'Forgive Cap Battle' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Join' })).toBeEnabled()
  expect(screen.getByText('Throw a green cap')).toBeVisible()
  const rules = screen.getByRole('button', { name: 'Game rules' })
  rules.focus()
  await user.keyboard('{Enter}')
  const dialog = await screen.findByRole('dialog', { name: 'Game rules' })
  expect(within(dialog).getByText('Settlement rules')).toBeVisible()
})

it('disables the lobby join action and explains why when the balance is empty', async () => {
  await openLobby(0)
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Balance must be positive to join'
  )
  expect(screen.getByRole('button', { name: 'Join' })).toBeDisabled()
})
