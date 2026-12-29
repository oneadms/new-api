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
import type { ColumnDef } from '@tanstack/react-table'
import { ArrowLeft, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  DataTablePagination,
  DataTableView,
  TruncatedCell,
  useDataTable,
} from '@/components/data-table'
import { Dialog } from '@/components/dialog'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber, formatQuota, formatTimestamp } from '@/lib/format'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { getReferrals, type ReferralUser } from '../api'

const firstPage = { pageIndex: 0, pageSize: 10 }
const emptyRows: ReferralUser[] = []

export function ReferralDashboard() {
  const { t } = useTranslation()
  return (
    <Dialog
      title={t('Referral Program')}
      contentClassName='sm:max-w-4xl'
      trigger={
        <Button variant='outline' size='sm'>
          <Users aria-hidden />
          {t('Referral Program')}
        </Button>
      }
    >
      <ReferralTable />
    </Dialog>
  )
}

function ReferralTable() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  // formatQuota reads the active currency from the store.
  useSystemConfigStore((state) => state.config.currency)
  const [keyword, setKeyword] = useState('')
  const [inviter, setInviter] = useState<ReferralUser>()
  const [overview, setOverview] = useState(firstPage)
  const [details, setDetails] = useState(firstPage)
  const pagination = inviter ? details : overview
  const params = {
    p: pagination.pageIndex + 1,
    page_size: pagination.pageSize,
    keyword: inviter ? undefined : keyword,
    inviter_id: inviter?.id,
  }
  const query = useQuery({
    queryKey: ['users', 'referrals', params],
    queryFn: () => getReferrals(params),
  })
  const columns = useMemo<ColumnDef<ReferralUser>[]>(() => {
    const identity: ColumnDef<ReferralUser> = {
      accessorKey: 'username',
      header: inviter ? t('Username') : t('Inviter'),
      cell: ({ row }) => (
        <div className='max-w-48'>
          <TruncatedCell>{row.original.username}</TruncatedCell>
          <span className='text-muted-foreground text-xs'>
            #{row.original.id}
          </span>
        </div>
      ),
    }
    if (inviter) {
      return [
        identity,
        {
          accessorKey: 'display_name',
          header: t('Display Name'),
          cell: ({ row }) => (
            <TruncatedCell className='max-w-48'>
              {row.original.display_name || '—'}
            </TruncatedCell>
          ),
        },
        {
          accessorKey: 'created_at',
          header: t('Registered'),
          cell: ({ row }) =>
            row.original.created_at > 0
              ? formatTimestamp(row.original.created_at)
              : '—',
        },
      ]
    }
    return [
      identity,
      {
        accessorKey: 'invitees',
        header: t('Invited Users'),
        cell: ({ row }) => (
          <Button
            variant='link'
            size='sm'
            className='px-0'
            disabled={!row.original.invitees}
            aria-label={`${t('Invited Users')}: ${row.original.username}`}
            onClick={() => {
              setDetails(firstPage)
              setInviter(row.original)
            }}
          >
            {formatNumber(row.original.invitees, locale)} · {t('View details')}
          </Button>
        ),
      },
      {
        accessorKey: 'earned',
        header: t('Total Earned'),
        cell: ({ row }) => formatQuota(row.original.earned ?? 0),
      },
      {
        accessorKey: 'available',
        header: t('Available Rewards'),
        cell: ({ row }) => formatQuota(row.original.available ?? 0),
      },
    ]
  }, [inviter, t, locale])
  const { table } = useDataTable({
    columns,
    data: query.data?.items ?? emptyRows,
    totalCount: query.data?.total ?? 0,
    manualPagination: true,
    pagination,
    onPaginationChange: inviter ? setDetails : setOverview,
  })
  const summary = inviter ?? query.data
  const searchLabel = [t('Username'), t('Display Name'), t('User ID')].join(
    ' / '
  )
  return (
    <div className='space-y-4'>
      {inviter ? (
        <div className='flex items-center gap-3'>
          <Button
            size='sm'
            variant='outline'
            onClick={() => setInviter(undefined)}
          >
            <ArrowLeft aria-hidden />
            {t('Back')}
          </Button>
          <span className='break-all'>
            {t('Inviter')}: {inviter.username} #{inviter.id}
          </span>
        </div>
      ) : (
        <form
          className='flex gap-2'
          onSubmit={(event) => {
            event.preventDefault()
            setKeyword(
              String(
                new FormData(event.currentTarget).get('keyword') ?? ''
              ).trim()
            )
            setOverview(firstPage)
          }}
        >
          <Input
            type='search'
            name='keyword'
            aria-label={searchLabel}
            placeholder={searchLabel}
            defaultValue={keyword}
          />
          <Button type='submit'>{t('Search')}</Button>
        </form>
      )}
      {summary && (
        <dl className='bg-muted/50 grid grid-cols-3 gap-3 rounded-lg p-3'>
          {[
            [t('Invited Users'), formatNumber(summary.invitees, locale)],
            [t('Total Earned'), formatQuota(summary.earned ?? 0)],
            [t('Available Rewards'), formatQuota(summary.available ?? 0)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className='text-muted-foreground text-xs'>{label}</dt>
              <dd className='mt-1 font-semibold [overflow-wrap:anywhere] tabular-nums sm:text-xl'>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {query.isError ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : (
        <>
          <DataTableView
            table={table}
            isLoading={query.isPending}
            emptyContent={t('No users')}
          />
          {query.data && <DataTablePagination compact table={table} />}
        </>
      )}
    </div>
  )
}
