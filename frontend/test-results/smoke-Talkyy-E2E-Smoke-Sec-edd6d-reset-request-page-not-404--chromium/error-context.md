# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: smoke.spec.js >> Talkyy E2E Smoke & Security QA >> login page forgot-password link navigates to a valid reset request page (not 404)
- Location: e2e\smoke.spec.js:18:3

# Error details

```
Error: expect(page).toHaveURL(expected) failed

Expected pattern: /\/password\/forgot/
Received string:  "http://localhost:5173/forgot-password"
Timeout: 5000ms

Call log:
  - Expect "toHaveURL" with timeout 5000ms
    14 × locator resolved to <html lang="en" data-theme="dark">…</html>
       - unexpected value "http://localhost:5173/forgot-password"

```

```yaml
- region "Notifications Alt+T"
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | 
  3  | test.describe('Talkyy E2E Smoke & Security QA', () => {
  4  |   test('home page renders without uncaught page errors', async ({ page }) => {
  5  |     const errors = [];
  6  |     page.on('pageerror', (err) => errors.push(err.message));
  7  | 
  8  |     await page.goto('/', { waitUntil: 'domcontentloaded' });
  9  |     await expect(page).toHaveTitle(/Talkyy/i);
  10 |     expect(errors).toEqual([]);
  11 |   });
  12 | 
  13 |   test('unauthenticated user visiting /chat is redirected to /login', async ({ page }) => {
  14 |     await page.goto('/chat', { waitUntil: 'domcontentloaded' });
  15 |     await expect(page).toHaveURL(/\/login/);
  16 |   });
  17 | 
  18 |   test('login page forgot-password link navigates to a valid reset request page (not 404)', async ({ page }) => {
  19 |     await page.goto('/login', { waitUntil: 'domcontentloaded' });
  20 |     const forgotLink = page.getByRole('link', { name: /forgot password/i });
  21 |     await expect(forgotLink).toBeVisible();
  22 |     await forgotLink.click();
  23 | 
> 24 |     await expect(page).toHaveURL(/\/password\/forgot/);
     |                        ^ Error: expect(page).toHaveURL(expected) failed
  25 |     await expect(page.getByText(/404|not found/i)).toHaveCount(0);
  26 |   });
  27 | });
  28 | 
```