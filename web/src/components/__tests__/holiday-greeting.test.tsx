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
import { render, screen } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, describe, expect, test, vi } from 'vitest'

import zh from '@/i18n/locales/zh.json'

import { HolidayGreeting } from '../holiday-greeting'

afterEach(() => {
  vi.useRealTimers()
})

describe('HolidayGreeting', () => {
  test('greets the reader on Christmas Day', () => {
    vi.setSystemTime(new Date(2026, 11, 25, 12))

    render(<HolidayGreeting />)

    expect(screen.getByText('Merry Christmas')).toBeVisible()
  })

  test('shows the Chinese greeting when the interface language is Chinese', async () => {
    vi.setSystemTime(new Date(2026, 11, 25, 12))
    const i18n = createInstance()
    await i18n.init({
      lng: 'zh',
      resources: { zh },
      interpolation: { escapeValue: false },
    })

    render(
      <I18nextProvider i18n={i18n}>
        <HolidayGreeting />
      </I18nextProvider>
    )

    expect(screen.getByText('圣诞快乐')).toBeVisible()
    expect(screen.queryByText('Merry Christmas')).not.toBeInTheDocument()
  })

  test('renders nothing outside the Christmas window so no empty gap remains', () => {
    vi.setSystemTime(new Date(2026, 11, 27, 12))

    const { container } = render(<HolidayGreeting className='mb-4' />)

    expect(container).toBeEmptyDOMElement()
  })
})
