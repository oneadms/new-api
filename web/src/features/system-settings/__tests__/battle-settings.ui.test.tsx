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
import { expect, it } from 'vitest'

import { SettingsPageProvider } from '../components/settings-page-context'
import { BattleSettingsSection } from '../operations/battle-settings-section'

it('shows match terms without a free play switch and rejects an impossible start count', async () => {
  const user = userEvent.setup()
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })
  const settings = {
    enabled: true,
    capQuota: 100,
    maxRoundGainQuota: 5000,
    maxDailyLossQuota: 20000,
    maxDailyGainQuota: 20000,
    allowNegativeBalance: false,
    maxPlayersPerRoom: 8,
    tickRate: 30,
    playerSpeed: 260,
    bulletSpeed: 780,
    fireCooldownMs: 220,
    matchEntryQuota: 5000,
    matchMinPlayers: 4,
    matchDurationSeconds: 300,
    matchStartAt: 0,
  }
  const actions = document.createElement('div')
  document.body.append(actions)
  try {
    render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <SettingsPageProvider actionsContainer={actions}>
            <BattleSettingsSection defaultValues={settings} />
          </SettingsPageProvider>
        </QueryClientProvider>
      </I18nextProvider>
    )
    expect(
      screen.queryByRole('switch', { name: 'Enable match mode' })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('spinbutton', { name: /Minimum balance/ })
    ).toBeVisible()
    const players = screen.getByRole('spinbutton', {
      name: 'Match start players',
    })
    await user.clear(players)
    await user.type(players, '9')
    await user.click(
      screen.getByRole('button', { name: 'Save Forgive Cap Battle settings' })
    )
    expect(
      await screen.findByText('The start count cannot exceed the room size.')
    ).toBeVisible()
  } finally {
    actions.remove()
  }
})
