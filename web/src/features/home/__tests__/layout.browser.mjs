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
// Run with the frontend dev server and the renderer's Playwright installed.
import assert from 'node:assert/strict'

import { chromium } from '../../../../../tools/quality-renderer/node_modules/playwright/index.mjs'

const baseURL = process.env.HOME_UI_URL ?? 'http://127.0.0.1:5173'
assert.ok(['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname))
const browser = await chromium.launch({
  executablePath: process.env.HOME_UI_BROWSER,
})
try {
  for (const locale of ['zh-CN', 'zh-TW', 'en', 'fr', 'ja', 'ru', 'vi']) {
    const page = await browser.newPage({ locale, reducedMotion: 'reduce' })
    const status = {
      setup: true,
      system_name: 'New API',
      status_page_enabled: true,
      register_enabled: locale !== 'en',
    }
    await page.route('**/api/**', (route) => {
      const data =
        new URL(route.request().url()).pathname === '/api/status' ? status : ''
      return route.fulfill({ json: { success: true, data } })
    })
    await page.goto(baseURL)
    const title = page.getByRole('heading', { level: 1 })
    await title.waitFor()
    if (locale === 'zh-CN') {
      const lettering = title.getByRole('img', { name: '一念通天万模归一' })
      await lettering.evaluate((image) => image.decode())
    } else {
      assert.equal(await title.getByRole('img').count(), 0)
      assert.ok((await title.innerText()).trim())
    }
    const actions = page.locator('.home-hero-actions').getByRole('button')
    assert.deepEqual(
      await actions.evaluateAll((links) => links.map((link) => link.pathname)),
      [status.register_enabled ? '/sign-up' : '/sign-in', '/pricing']
    )
    await page.evaluate(() => document.fonts.ready)
    for (const width of [390, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 })
      const header = page.getByRole('banner')
      assert.ok(
        await header.evaluate((el) => el.scrollWidth <= el.clientWidth),
        locale
      )
      assert.equal(
        await header.getByRole('navigation').isVisible(),
        width >= 1024
      )
      for (const element of [title, ...(await actions.all())]) {
        const box = await element.boundingBox()
        assert.ok(
          box && box.width > 0 && box.x >= 0 && box.x + box.width <= width
        )
      }
      const marks = page.locator('.home-provider-names li')
      const rowSizes = await marks.evaluateAll((items) => {
        const rows = []
        let bottom = 0
        for (const mark of items) {
          const box = mark.getBoundingClientRect()
          if (box.top >= bottom) rows.push(0)
          rows[rows.length - 1]++
          bottom = box.bottom
        }
        return rows
      })
      assert.deepEqual(rowSizes, width === 390 ? [3, 3] : [6], locale)
    }
    await page.close()
  }
} finally {
  await browser.close()
}
