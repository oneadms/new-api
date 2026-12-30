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
import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import { getBattleRooms } from './api'
import type { RoomAction } from './types'

export function WaitingRooms(props: {
  disabled: boolean
  onJoin: (action: RoomAction) => void
  minPlayers: number
  maxPlayers: number
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const rooms = useQuery({
    queryKey: ['battle-rooms'],
    queryFn: getBattleRooms,
    refetchInterval: 3000,
    meta: { errorToast: false },
  })
  return (
    <section
      aria-label={t('Open rooms')}
      className='shrink-0 rounded-xl border p-4'
    >
      <h2 className='flex items-center gap-2 text-base font-medium'>
        <Users className='size-4' aria-hidden />
        {t('Open rooms')}
      </h2>
      <p className='text-muted-foreground mt-2 text-xs leading-relaxed'>
        {t('Quick match fills an open room first. New rooms are public.')}
      </p>
      {rooms.isPending && <LoadingState className='min-h-24' size='sm' />}
      {rooms.isError && (
        <ErrorState
          className='min-h-24 px-0'
          onRetry={() => void rooms.refetch()}
        />
      )}
      {rooms.isSuccess && rooms.data.length === 0 && (
        <EmptyState
          className='min-h-24 gap-1 p-2'
          title={t('No open rooms yet')}
          icon={Users}
        />
      )}
      {rooms.isSuccess && rooms.data.length > 0 && (
        <ul className='mt-3 max-h-64 divide-y overflow-y-auto'>
          {rooms.data.map((room) => (
            <li
              key={room.room_id}
              className='flex flex-wrap items-center justify-between gap-2 py-2'
            >
              <div>
                <div className='font-mono text-sm font-semibold'>
                  {room.room_id}
                </div>
                <div className='text-muted-foreground text-xs'>
                  {t('Waiting for players {{count}}/{{min}}', {
                    count: room.players,
                    min: formatNumber(
                      room.players >= props.minPlayers
                        ? props.maxPlayers
                        : props.minPlayers,
                      locale
                    ),
                  })}
                </div>
              </div>
              <Button
                variant='outline'
                size='sm'
                disabled={props.disabled || room.players >= props.maxPlayers}
                aria-label={`${t('Join')} ${room.room_id}`}
                onClick={() =>
                  props.onJoin({ action: 'join', room: room.room_id })
                }
              >
                {t('Join')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
