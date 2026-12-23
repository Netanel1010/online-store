import type { Page } from '@playwright/test'
import { expectNoAxeViolations } from './support/a11y'
import { expect, test } from './support/test'

const launcher = (page: Page) => page.getByRole('button', { name: 'קייסי עוזר AI, פתיחת הצ׳אט' })
const chat = (page: Page) => page.getByRole('dialog', { name: 'קייסי' })

async function ask(page: Page, text: string) {
  await chat(page).getByRole('textbox').fill(text)
  await page.keyboard.press('Enter')
}

test('a visitor asks, follows the link to the product, and the conversation stays open', async ({
  page,
}) => {
  await page.goto('')
  await launcher(page).click()
  await expectNoAxeViolations(page)
  await ask(page, 'כרטיס מסך')

  // The card of the product, with the name and the price of the catalog.
  const link = chat(page).getByRole('listitem').getByRole('link', { name: /₪/ })
  await expect(link).toBeVisible()
  await expectNoAxeViolations(page)
  await link.click()

  await expect(page).toHaveURL(/\/online-store\/products\/[^/]+$/)
  await expect(chat(page)).toContainText('קיבלתי: כרטיס מסך')
  // The page beside the window is still usable.
  await page.getByRole('searchbox').first().click()
  await page.getByRole('searchbox').first().fill('intel')
  await expect(chat(page)).toBeVisible()
  // A click on an empty place closes it.
  await page.getByRole('main').click({ position: { x: 3, y: 3 } })
  await expect(chat(page)).toBeHidden()
})

test('a visitor rates an answer and says what was wrong with it', async ({ page }) => {
  await page.goto('')
  await launcher(page).click()
  await ask(page, 'כרטיס מסך')

  await chat(page).getByRole('button', { name: 'התשובה לא עזרה' }).click()
  await expect(chat(page).getByRole('button', { name: 'לא התאים לי' })).toBeInViewport()
  await expectNoAxeViolations(page)
  const saved = page.waitForResponse((response) => response.url().endsWith('/api/chat/feedback'))
  await chat(page).getByRole('button', { name: 'לא התאים לי' }).click()

  expect((await saved).status()).toBe(204)
  await expect(chat(page)).toContainText('תודה!')
  await expectNoAxeViolations(page)
})

test('the store works when the assistant does not', async ({ page }) => {
  await page.goto('')
  await launcher(page).click()
  await ask(page, 'תקלה')

  await expect(chat(page)).toContainText('הצ׳אט לא זמין כרגע')
  await expectNoAxeViolations(page)
  await page.keyboard.press('Escape')
  await expect(chat(page)).toBeHidden()
  await expect(launcher(page)).toBeFocused()
})

test('the window can be light, and stays so after a reload', async ({ page }) => {
  await page.goto('')
  await launcher(page).click()
  await ask(page, 'כרטיס מסך')
  await expect(chat(page).getByRole('listitem').getByRole('link', { name: /₪/ })).toBeVisible()

  await chat(page).getByRole('button', { name: 'מעבר לחלון בהיר' }).click()
  await expect(chat(page)).toHaveAttribute('data-theme', 'light')
  await expect(chat(page)).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expectNoAxeViolations(page)

  await page.reload()
  await launcher(page).click()
  await expect(chat(page)).toHaveAttribute('data-theme', 'light')
  await expect(chat(page).getByRole('button', { name: 'מעבר לחלון כהה' })).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true })

  test('scrolling the page leaves the chat open, and a tap beside it closes it', async ({
    page,
  }) => {
    await page.goto('')
    await launcher(page).tap()
    await expect(chat(page)).toBeVisible()
    await page.mouse.move(160, 90)
    await page.mouse.wheel(0, 300)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100)
    await expect(chat(page)).toBeVisible()

    await page.touchscreen.tap(160, 100)
    await expect(chat(page)).toBeHidden()
  })

  test('the chat floats over the page, fits it, and makes way for the page of a link', async ({
    page,
  }) => {
    await page.goto('')
    await launcher(page).click()
    await ask(page, 'א'.repeat(300))
    const card = chat(page).getByRole('listitem').getByRole('link', { name: /₪/ })
    await expect(card).toBeVisible()

    // Not the whole screen: the page is seen above it and can still be used.
    const box = (await chat(page).boundingBox())!
    expect(box.x).toBe(10)
    expect(box.width).toBe(320 - 2 * 10)
    expect(box.y).toBeGreaterThan(130)
    expect(box.y + box.height).toBe(568 - 10)
    await expect(page.getByRole('button', { name: 'פתיחת תפריט' })).toBeInViewport()

    // The title stays on one line next to the buttons.
    const title = (await chat(page).getByRole('heading').boundingBox())!
    expect(title.height).toBeLessThan(30)
    const overflow = await chat(page)
      .getByRole('log')
      .evaluate((log) => log.scrollWidth - log.clientWidth)
    expect(overflow).toBe(0)
    await expect(chat(page).getByRole('button', { name: 'שליחה' })).toBeInViewport()
    await expectNoAxeViolations(page)

    await card.click()
    await expect(chat(page)).toBeHidden()
    await expect(page).toHaveURL(/\/products\//)
  })
})
