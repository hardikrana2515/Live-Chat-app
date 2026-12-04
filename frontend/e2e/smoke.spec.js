import { test, expect } from '@playwright/test';

test.describe('Talkyy E2E Smoke & Security QA', () => {
  test('home page renders without uncaught page errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveTitle(/Talkyy/i);
    expect(errors).toEqual([]);
  });

  test('unauthenticated user visiting /chat is redirected to /login', async ({ page }) => {
    await page.goto('/chat', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/login/);
  });

  test('login page forgot-password link navigates to a valid reset request page (not 404)', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    const forgotLink = page.getByRole('link', { name: /forgot password/i });
    await expect(forgotLink).toBeVisible();
    await forgotLink.click();

    await expect(page).toHaveURL(/\/password\/forgot/);
    await expect(page.getByText(/404|not found/i)).toHaveCount(0);
  });
});
