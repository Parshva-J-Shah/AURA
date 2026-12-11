import { test, expect } from '@playwright/test';

test.describe('AURA End-to-End Smoke Suite (Section 12 & Safety Rules)', () => {
  test('completes full 7-step Demo flow, verifies Golden Test numbers, and ends cleanly', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/');
    await expect(page.getByText('Trust', { exact: false }).first()).toBeVisible();

    // Start guided Demo mode
    await page.getByRole('button', { name: /Demo/i }).first().click();
    await expect(page).toHaveURL(/\/command/);
    await expect(page.getByRole('region', { name: /Guided Demo Player/i })).toBeVisible();

    // Step 1 -> Step 2 (Nearest penalized)
    await expect(page.getByText(/1 \/ 7/)).toBeVisible();
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/2 \/ 7/)).toBeVisible();

    // Step 3 (Hospital B recommended 92/100, 42.2m)
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/3 \/ 7/)).toBeVisible();
    await expect(page.getByText('92/100').first()).toBeVisible();
    await expect(page.getByText('42.2').first()).toBeVisible();

    // Step 4 (Accept updates responsiveness only, readiness stays 92)
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/4 \/ 7/)).toBeVisible();
    await expect(page.getByText('Accepted ✅').first()).toBeVisible();
    await expect(page.getByText('92/100').first()).toBeVisible();

    // Step 5 (Hindmata flooded -> 49.2m & PNR prompt)
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/5 \/ 7/)).toBeVisible();
    await expect(page.getByText('49.2').first()).toBeVisible();

    // Step 6 (Soft-Hold conflict detector)
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/6 \/ 7/)).toBeVisible();

    // Step 7 (Hospital B cath unavailable -> Twin-Lock failover to C)
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/7 \/ 7/)).toBeVisible();
    await expect(page.getByText(/Diverted to Hospital C/i).first()).toBeVisible();

    // End card
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText('Try it yourself')).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('verifies Cross-Tab BroadcastChannel sync between Hospital Console and Command Center', async ({ context }) => {
    const cmdPage = await context.newPage();
    const hospPage = await context.newPage();

    await cmdPage.goto('/command');
    await hospPage.goto('/hospital');

    await hospPage.getByRole('button', { name: 'Accept', exact: true }).first().click();
    await expect(cmdPage.getByText('Accepted ✅').first()).toBeVisible({ timeout: 5000 });
    await expect(cmdPage.getByText('92/100').first()).toBeVisible();
  });

  test('verifies Crew App offline tunnel mode & Family tracking zero medical data', async ({ page }) => {
    await page.goto('/crew');
    await page.getByRole('button', { name: /Online/i }).click();
    await expect(page.getByText(/STALE/i).first()).toBeVisible();

    await page.goto('/track/demo-01');
    await expect(page.getByText('We only show where the patient is going')).toBeVisible();
    const text = (await page.locator('main').innerText()).toLowerCase();
    expect(text).not.toContain('cardiac');
    expect(text).not.toContain('stemi');
  });
});
