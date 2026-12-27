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
import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { Snowfall } from '../snowfall'

// jsdom has no canvas, so the drawing loop returns before it starts. These
// tests cover what is observable without one (mount gating and accessibility);
// the running loop, its colours and reduced-motion still frame are verified in
// a real browser.

function renderOn(date: Date) {
  vi.setSystemTime(date)
  return render(<Snowfall />)
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Snowfall', () => {
  test('is transparent to assistive technology and to pointer input in season', () => {
    renderOn(new Date(2026, 11, 25, 12))

    const canvas = document.querySelector('canvas')
    expect(canvas).toHaveAttribute('aria-hidden', 'true')
    expect(canvas).toHaveClass('pointer-events-none')
    expect(canvas).toHaveClass('fixed')
  })

  test.each([new Date(2026, 11, 27, 12), new Date(2027, 0, 1, 23, 59, 59)])(
    'keeps snowfall visible through New Year (%s)',
    (date) => {
      renderOn(date)

      expect(document.querySelector('canvas')).toBeInTheDocument()
    }
  )

  test.each([new Date(2026, 11, 23, 23, 59, 59), new Date(2027, 0, 2, 0)])(
    'hides snowfall outside the holiday window (%s)',
    (date) => {
      renderOn(date)

      expect(document.querySelector('canvas')).not.toBeInTheDocument()
    }
  )
})
