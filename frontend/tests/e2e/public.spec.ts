import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

test('landing page is calm, navigable, and has no serious axe findings', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /feelings deserve/i })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Create account' }).first()).toBeVisible()
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(results.violations.filter((item) => ['serious', 'critical'].includes(item.impact ?? ''))).toEqual([])
})

test('registration keeps age and care boundaries clear on small screens', async ({ page }) => {
  await page.goto('/register')
  await expect(page.getByRole('heading', { name: /calm space/i })).toBeVisible()
  await expect(page.getByLabel('Birth year')).toBeVisible()
  await expect(page.getByText(/not emergency or medical care/i)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
})

test('a blank birth year asks for one, and does not say you are too young', async ({ page }) => {
  await page.goto('/register')
  await page.getByLabel('Email').fill('sam@example.com')
  await page.getByLabel('Password').fill('long-enough')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Enter the year you were born, like 1990')).toBeVisible()
  await expect(page.getByText(/must be at least 18/i)).toHaveCount(0)
})

test('the sample check-in answers, and sends nothing', async ({ page }) => {
  const sent: string[] = []
  page.on('request', (r) => { if (['xhr', 'fetch'].includes(r.resourceType())) sent.push(r.url()) })
  await page.goto('/')
  await page.getByRole('button', { name: 'Heavy' }).click()
  await expect(page.getByRole('button', { name: 'Heavy' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/Heavy days are real/)).toBeVisible()
  await expect(page.getByRole('link', { name: /Create account to keep track/ })).toBeVisible()
  expect(sent.filter((url) => url.includes('/emotion'))).toEqual([])
})

test('policy, terms and contact open without an account, at the top', async ({ page }) => {
  await page.goto('/')
  for (const [link, title] of [['Privacy policy', 'Privacy policy'], ['Terms', 'Terms of use'], ['Contact', 'Contact']]) {
    await page.locator('footer').getByRole('link', { name: link, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeInViewport()
    await expect(page).toHaveTitle(`${title} · Saaya`)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(results.violations.filter((item) => ['serious', 'critical'].includes(item.impact ?? ''))).toEqual([])
  }
})

test('a wrong email is pointed out on leaving the field', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill('sam')
  await page.getByLabel('Password').focus()
  await expect(page.getByText('Enter your email, like name@example.com')).toBeVisible()
  await expect(page.getByLabel('Email')).toHaveAccessibleDescription('Enter your email, like name@example.com')
})
