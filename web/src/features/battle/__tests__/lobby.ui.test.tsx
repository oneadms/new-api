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
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { formatQuota } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

import { Battle } from '..'

const auth = useAuthStore.getState().auth
afterEach(() => {
  useAuthStore.setState({ auth })
  vi.unstubAllGlobals()
})

async function openLobby(
  quota: number,
  rooms: { room_id: string; players: number }[] = []
) {
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const sockets: Array<{ url: string; ws: EventTarget }> = []
  vi.stubGlobal(
    'WebSocket',
    class extends EventTarget {
      static OPEN = 1
      readyState = 1
      constructor(url: string) {
        super()
        sockets.push({ url, ws: this })
      }
      close() {}
      send() {}
    }
  )
  useAuthStore.setState({ auth: { ...auth, accessToken: 'test' } })
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: {
      success: true,
      data:
        url === '/api/battle/rooms'
          ? rooms
          : {
              enabled: true,
              quota,
              match_entry_quota: 5000,
              join_required_quota: 5000,
              match_duration_seconds: 300,
              match_min_players: 4,
              max_players: 8,
            },
    },
  }))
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
  return sockets
}

it('shows match terms, both lobby actions and keyboard access to rules', async () => {
  const user = userEvent.setup()
  await openLobby(500000)
  expect(screen.getByRole('img', { name: 'Forgive Cap Battle' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Quick match' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Create room' })).toBeEnabled()
  expect(screen.getByText(/Minimum balance/)).toHaveTextContent(
    formatQuota(5000)
  )
  expect(screen.getByText('Match start players: 4')).toBeVisible()
  expect(screen.getByText('Match duration: 300 seconds')).toBeVisible()
  expect(await screen.findByText('No open rooms yet')).toBeVisible()
  expect(screen.getByText('Throw a green cap')).toBeVisible()
  const rules = screen.getByRole('button', { name: 'Game rules' })
  rules.focus()
  await user.keyboard('{Enter}')
  const dialog = await screen.findByRole('dialog', { name: 'Game rules' })
  expect(within(dialog).getByText('Settlement rules')).toBeVisible()
})

it('blocks all three entry routes below the minimum even when the balance is positive', async () => {
  await openLobby(4999, [{ room_id: 'AB123456', players: 2 }])
  expect(screen.getByRole('alert')).toHaveTextContent(/Balance must cover/)
  for (const name of ['Quick match', 'Create room', 'Join AB123456']) {
    expect(await screen.findByRole('button', { name })).toBeDisabled()
  }
})

it.each([
  ['Quick match', 'action=quick'],
  ['Create room', 'action=create'],
  ['Join AB123456', 'action=join&room=AB123456'],
])(
  'routes %s to the server and permits leaving before kickoff',
  async (name, query) => {
    const user = userEvent.setup()
    const sockets = await openLobby(5000, [{ room_id: 'AB123456', players: 2 }])
    await user.click(await screen.findByRole('button', { name }))
    expect(sockets).toHaveLength(1)
    expect(new URL(sockets[0].url).search.slice(1)).toBe(query)
    expect(screen.getByRole('button', { name: 'Quick match' })).toBeDisabled()
    act(() => {
      for (const data of [
        { type: 'joined', room_id: 'AB123456' },
        {
          type: 'snapshot',
          room_id: 'AB123456',
          match_phase: 'waiting',
          match_min_players: 4,
          players: [{ user_id: 1 }],
        },
      ]) {
        sockets[0].ws.dispatchEvent(
          new MessageEvent('message', { data: JSON.stringify(data) })
        )
      }
    })
    expect(await screen.findByText('Waiting for players 1/4')).toBeVisible()
    expect(screen.getByText('AB123456')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(
      await screen.findByRole('button', { name: 'Quick match' })
    ).toBeEnabled()
  }
)
