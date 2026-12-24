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
import { SnowIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useTranslation } from 'react-i18next'

import { isChristmasSeason } from '@/lib/holiday-season'
import { cn } from '@/lib/utils'

type HolidayGreetingProps = {
  className?: string
}

/**
 * Seasonal greeting pill. Renders nothing outside the Christmas window, so it
 * can stay mounted year-round without leaving an empty gap in the layout.
 */
export function HolidayGreeting(props: HolidayGreetingProps) {
  const { t } = useTranslation()
  if (!isChristmasSeason()) return null

  return (
    <p
      className={cn(
        'bg-primary/8 text-muted-foreground ring-primary/15 inline-flex items-center gap-2 rounded-full py-1.5 pr-3.5 pl-3 text-[11px] font-medium tracking-[0.04em] ring-1',
        props.className
      )}
    >
      <HugeiconsIcon
        className='text-primary'
        icon={SnowIcon}
        size={14}
        aria-hidden='true'
      />
      {t('Merry Christmas')}
    </p>
  )
}
