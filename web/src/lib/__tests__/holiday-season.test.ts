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
import { describe, expect, test } from 'vitest'

import { isChristmasSeason } from '../holiday-season'

function december(day: number, hour = 12): Date {
  return new Date(2026, 11, day, hour, 0, 0, 0)
}

describe('isChristmasSeason', () => {
  test('is false on the day before Christmas Eve', () => {
    expect(isChristmasSeason(december(23, 23))).toBe(false)
  })

  test('is true from the start of Christmas Eve through the end of Boxing Day', () => {
    expect(isChristmasSeason(december(24, 0))).toBe(true)
    expect(isChristmasSeason(december(25))).toBe(true)
    expect(isChristmasSeason(december(26, 23))).toBe(true)
  })

  test('is false from December 27 so the decoration retires itself', () => {
    expect(isChristmasSeason(december(27, 0))).toBe(false)
  })

  test('is false on the same dates in other months', () => {
    // 24–26 of a non-December month must not switch the decoration on.
    expect(isChristmasSeason(new Date(2026, 10, 25))).toBe(false)
    expect(isChristmasSeason(new Date(2027, 0, 1))).toBe(false)
  })
})
