import { test, expect } from '@playwright/test';

test.describe('Full Onboarding UI Flow: Login -> 2FA -> Vault Backup -> Avatar (Skippable)', () => {
  test('walks through 2FA -> Vault Backup -> Skippable Profile Pic Upload', async ({ page }) => {
    const fakeUser = {
      _id: 'u_e2e_1',
      name: 'E2E User',
      email: 'e2e@example.com',
      userName: 'e2euser',
      avtar: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      twoFactor: { enabled: false },
    };

    let twoFactorEnabled = false;
    let hasVault = false;

    await page.route('**/api/ChatApp/user/**', async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.endsWith('/login') && method === 'POST') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            statusCode: 200,
            data: { loggedinUser: fakeUser, Authtoken: 'e2e_jwt_token' },
            message: 'Logged in',
          }),
        });
      }
      if (url.endsWith('/2fa/status')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { enabled: twoFactorEnabled, backupCodesRemaining: 8 } }),
        });
      }
      if (url.endsWith('/2fa/setup') && method === 'POST') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              qrCode: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
              manualKey: 'JBSWY3DPEHPK3PXP',
            },
          }),
        });
      }
      if (url.endsWith('/2fa/confirm') && method === 'POST') {
        twoFactorEnabled = true;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: { enabled: true, backupCodes: ['AAAA-BBBB', 'CCCC-DDDD'] },
          }),
        });
      }
      if (url.endsWith('/getUser')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { ...fakeUser, twoFactor: { enabled: twoFactorEnabled } } }),
        });
      }
      if (url.endsWith('/vault') && method === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: { hasIdentity: hasVault, hasVault, identityId: '', version: 1, publicKey: '', vault: null },
          }),
        });
      }
      if (url.endsWith('/vault') && method === 'POST') {
        hasVault = true;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { version: 1 } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: [] }),
      });
    });

    await page.route('**/api/ChatApp/Chat/**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) })
    );

    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.locator('#email').fill('e2e@example.com');
    await page.locator('#password').fill('TestPass1!');
    await page.getByRole('button', { name: /continue/i }).click();

    await expect(page).toHaveURL(/\/chat/);

    // Step 1: Mandatory 2FA Setup
    await expect(page.getByRole('heading', { name: /Two-Factor Authentication/i })).toBeVisible();
    await page.getByPlaceholder('••••••').fill('123456');
    await page.getByRole('button', { name: /Verify & Enable/i }).click();

    await expect(page.getByText('AAAA-BBBB')).toBeVisible();
    await page.getByRole('button', { name: /I Have Saved My Codes/i }).click();

    // Step 2: Mandatory Vault Backup
    await expect(page.getByText('Secure Your Conversations')).toBeVisible();
    await page.getByRole('checkbox', { name: /I have saved my Recovery Key/i }).check();
    await page.getByRole('button', { name: /Activate & Save Backup/i }).click();

    // Step 3: Skippable Profile Pic Upload
    await expect(page.getByRole('heading', { name: 'Add a Profile Picture' })).toBeVisible();
    await page.getByRole('button', { name: /Skip for now/i }).click();

    await expect(page.getByRole('heading', { name: 'Add a Profile Picture' })).toHaveCount(0);
  });
});
