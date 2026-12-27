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
/**
 * Seasonal decoration is time-boxed so it disappears on its own and never has
 * to be reverted by hand. The date is read in the visitor's local time.
 */
const CHRISTMAS_MONTH_INDEX = 11 // December
const CHRISTMAS_FIRST_DAY = 24
const CHRISTMAS_LAST_DAY = 26

export function isChristmasSeason(now = new Date()): boolean {
  if (now.getMonth() !== CHRISTMAS_MONTH_INDEX) return false
  const day = now.getDate()
  return day >= CHRISTMAS_FIRST_DAY && day <= CHRISTMAS_LAST_DAY
}

// Snowfall continues through New Year's Day without extending the greeting.
export function isSnowfallSeason(now = new Date()): boolean {
  const month = now.getMonth()
  const day = now.getDate()
  return (
    (month === CHRISTMAS_MONTH_INDEX && day >= CHRISTMAS_FIRST_DAY) ||
    (month === 0 && day === 1)
  )
}
