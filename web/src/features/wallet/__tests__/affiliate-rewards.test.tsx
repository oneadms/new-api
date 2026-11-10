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
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, expect, test, vi } from 'vitest'

import en from '@/i18n/locales/en.json'
import fr from '@/i18n/locales/fr.json'
import ja from '@/i18n/locales/ja.json'
import ru from '@/i18n/locales/ru.json'
import viLocale from '@/i18n/locales/vi.json'
import zhTW from '@/i18n/locales/zh-TW.json'
import zh from '@/i18n/locales/zh.json'

import { AffiliateRewardsCard } from '../components/affiliate-rewards-card'
import type { UserWalletData } from '../types'

const i18n = createInstance()
const walletUser: UserWalletData = {
  id: 1,
  username: 'inviter',
  quota: 500000,
  used_quota: 0,
  request_count: 0,
  aff_quota: 100000,
  aff_history_quota: 150000,
  aff_count: 2,
  group: 'default',
}

beforeEach(async () => {
  await i18n.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: 'en',
    keySeparator: false,
    nsSeparator: false,
    resources: { en, fr, ja, ru, vi: viLocale, zhCN: zh, zhTW },
    interpolation: { escapeValue: false },
  })
})

test('an enabled top-up reward shows the full direct-invite and credited-quota explanation without truncation', () => {
  render(
    <AffiliateRewardsCard
      user={walletUser}
      affiliateLink='https://example.com/register?aff=friend'
      topupReferralRewardPercent={12.34}
      onTransfer={vi.fn()}
    />
  )
  const description = screen.getByText(
    'Earn 12.34% of the credited quota from each successful online top-up by users you directly invited. Transfer accumulated rewards to your balance anytime.'
  )
  expect(description).toBeVisible()
  expect(description).not.toHaveClass('line-clamp-1')
  expect(description).not.toHaveClass('truncate')
  expect(
    screen.getByText(
      'Redemption codes, subscription purchases, and balance adjustments by administrators do not earn referral rewards.'
    )
  ).toBeVisible()
})

test.each([0, undefined])(
  'a disabled or missing percentage (%s) keeps the registration referral description',
  (percent) => {
    render(
      <AffiliateRewardsCard
        user={null}
        affiliateLink=''
        topupReferralRewardPercent={percent}
        onTransfer={vi.fn()}
      />
    )
    expect(
      screen.getByText(
        'Earn rewards when users join through your referral link. Transfer accumulated rewards to your balance anytime.'
      )
    ).toBeVisible()
    expect(screen.queryByText(/credited quota/)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Transfer to Balance' })
    ).not.toBeInTheDocument()
  }
)

test('unconfirmed compliance hides top-up rewards and keeps balance transfer disabled', () => {
  render(
    <AffiliateRewardsCard
      user={walletUser}
      affiliateLink='https://example.com/register?aff=friend'
      topupReferralRewardPercent={12.34}
      complianceConfirmed={false}
      onTransfer={vi.fn()}
    />
  )
  expect(screen.queryByText(/credited quota/)).not.toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: 'Transfer to Balance' })
  ).toBeDisabled()
  expect(
    screen.getByText(
      'Referral reward transfer is disabled until the administrator confirms compliance terms.'
    )
  ).toBeVisible()
})

test('existing accumulated rewards remain transferable by keyboard when top-up rewards are enabled', async () => {
  const user = userEvent.setup()
  const onTransfer = vi.fn()
  render(
    <AffiliateRewardsCard
      user={walletUser}
      affiliateLink='https://example.com/register?aff=friend'
      topupReferralRewardPercent={5}
      onTransfer={onTransfer}
    />
  )
  const transfer = screen.getByRole('button', { name: 'Transfer to Balance' })
  transfer.focus()
  await user.keyboard('{Enter}')
  expect(onTransfer).toHaveBeenCalledTimes(1)
})

test.each([
  ['zhCN', '12.34'],
  ['zhTW', '12.34'],
  ['en', '12.34'],
  ['fr', '12,34'],
  ['ru', '12,34'],
  ['ja', '12.34'],
  ['vi', '12,34'],
  ['invalid_locale!', '12.34'],
])(
  'switching to interface language %s updates the referral percentage with a valid locale',
  async (language, expectedPercent) => {
    render(
      <I18nextProvider i18n={i18n}>
        <AffiliateRewardsCard
          user={walletUser}
          affiliateLink='https://example.com/register?aff=friend'
          topupReferralRewardPercent={12.34}
          onTransfer={vi.fn()}
        />
      </I18nextProvider>
    )
    expect(screen.getByText(/Earn 12\.34% of the credited quota/)).toBeVisible()
    await act(() => i18n.changeLanguage(language))
    expect(
      screen.getByText((content) =>
        content.replaceAll(/\s/g, '').includes(`${expectedPercent}%`)
      )
    ).toBeVisible()
    if (!['en', 'invalid_locale!'].includes(language)) {
      expect(
        screen.queryByText(/Earn .* of the credited quota/)
      ).not.toBeInTheDocument()
    }
  }
)
