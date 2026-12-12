import { test, expect, type Page } from '@playwright/test';

const BACKEND_URL = 'http://127.0.0.1:8000';

async function waitForLiveBadge(page: Page): Promise<void> {
  const badge = page.getByTestId('connection-badge');
  await expect(badge).toBeVisible({ timeout: 15000 });
  await expect(badge).toContainText(/Live/i, { timeout: 15000 });
}

test.describe('AURA Live Full-Stack E2E Suite (Section 9C)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.post(`${BACKEND_URL}/v1/sim/reset?seed=202604`);
    expect(res.ok()).toBe(true);
  });

  test('1. Golden 3-minute demo flow in live mode ends in Hospital C failover cleanly', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.goto('/');
    await waitForLiveBadge(page);
    await expect(page.getByText('Trust', { exact: false }).first()).toBeVisible();

    await page.getByRole('button', { name: /Demo/i }).first().click();
    await expect(page).toHaveURL(/\/command/);
    await expect(page.getByRole('region', { name: /Guided Demo Player/i })).toBeVisible();

    // Step 1 -> 2 -> 3
    await expect(page.getByText(/1 \/ 7/)).toBeVisible();
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/2 \/ 7/)).toBeVisible();
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/3 \/ 7/)).toBeVisible();
    await expect(page.getByText('92/100').first()).toBeVisible();
    await expect(page.getByText('42.2').first()).toBeVisible();

    // Step 4: Accept does not change readiness
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/4 \/ 7/)).toBeVisible();
    await expect(page.getByText('Accepted ✅').first()).toBeVisible();
    await expect(page.getByText('92/100').first()).toBeVisible();

    // Step 5: Hindmata flooded -> 49.2m & PNR
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/5 \/ 7/)).toBeVisible();
    await expect(page.getByText('49.2').first()).toBeVisible({ timeout: 8000 });

    // Step 6 & 7: Soft-hold & failover to Hospital C
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/6 \/ 7/)).toBeVisible();
    await page.getByRole('button', { name: 'Next demo step' }).click();
    await expect(page.getByText(/7 \/ 7/)).toBeVisible();
    await expect(page.getByText(/Diverted to Hospital C/i).first()).toBeVisible({ timeout: 8000 });

    expect(pageErrors).toEqual([]);
  });

  test('2. Accept changes responsiveness only; resource confirmation toggle updates readiness', async ({ page }) => {
    await page.goto('/hospital');
    await waitForLiveBadge(page);

    // Before Accept: readiness 92/100
    await expect(page.getByText('92/100').first()).toBeVisible();

    // Click Accept handshake button -> readiness MUST stay 92/100
    await page.getByRole('button', { name: 'Accept', exact: true }).first().click();
    await expect(page.getByText('Status: ACCEPTED')).toBeVisible({ timeout: 8000 });
    await expect(page.getByText('92/100').first()).toBeVisible();

    // Toggle Cath Lab resource to Unavailable -> readiness drops significantly
    const cathBtn = page.locator('button', { hasText: 'Cath Lab' }).first();
    await cathBtn.click();
    await expect(cathBtn).toContainText('Unavailable', { timeout: 8000 });
    await expect(page.getByText('92/100')).toHaveCount(0, { timeout: 8000 });

    // Toggle back to Confirmed Ready -> fresh confirmation (age=0) raises readiness >= 90/100
    await cathBtn.click();
    await expect(cathBtn).toContainText('Confirmed Ready', { timeout: 8000 });
    await expect(page.getByText(/9[0-9]\/100/).first()).toBeVisible({ timeout: 8000 });
  });

  test('3. Silence timeout transitions handshake to Unconfirmed ⚠️, alerts dispatcher, and keeps hospital selectable', async ({ page }) => {
    await page.goto('/hospital');
    await waitForLiveBadge(page);

    await page.getByRole('button', { name: /Simulate Silence Timeout/i }).first().click();
    await expect(page.getByText('Status: UNCONFIRMED')).toBeVisible({ timeout: 8000 });

    await page.goto('/command');
    await waitForLiveBadge(page);
    await expect(page.getByText('Unconfirmed ⚠️').first()).toBeVisible({ timeout: 8000 });

    // Hospital B remains selectable in the ranking list
    const hospBRow = page.getByText('Hospital B').first();
    await expect(hospBRow).toBeVisible();
    await hospBRow.click();
    await expect(page.getByText(/Operational ranking/i).first()).toBeVisible();
  });

  test('4. Soft-hold 409 conflict surfaces real backend Conflict UI with alternative & Dispatcher override', async ({ page }) => {
    await page.goto('/command');
    await waitForLiveBadge(page);

    // Second emergency tries to reserve Hospital B cathLab already soft-held -> real HTTP 409
    await page.getByRole('button', { name: /Second emergency arrives/i }).click();

    const banner = page.getByTestId('hold-conflict-banner');
    await expect(banner).toBeVisible({ timeout: 10000 });
    await expect(banner).toContainText('Soft-Hold Slot Conflict (409)');
    await expect(banner.getByRole('button', { name: /Dispatcher override/i })).toBeVisible();
    await expect(banner.getByRole('button', { name: /Switch →/i }).first()).toBeVisible();

    // Resolving via Switch or Override clears conflict banner
    await banner.getByRole('button', { name: /Switch →/i }).first().click();
    await expect(banner).toBeHidden({ timeout: 8000 });
  });

  test('5. One chaos click cascades across ranking, ETA, timeline (cause_id), KPIs, and Analytics', async ({ page }) => {
    await page.goto('/command');
    await waitForLiveBadge(page);
    await expect(page.getByText('42.2m').first()).toBeVisible();

    const start = Date.now();
    await page.getByRole('button', { name: /Hindmata flooded/i }).click();

    await expect(page.getByText('49.2m').first()).toBeVisible({ timeout: 5000 });
    const elapsedMs = Date.now() - start;
    expect(elapsedMs).toBeLessThan(4000);

    // Causal cascade badge (grouped by cause_id) & timeline entry appear
    await expect(page.locator('span', { hasText: /^\d+×\s+/ }).first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/Hindmata/i).first()).toBeVisible();
    // Flood-Affected Routes KPI reflects active monsoon penalty
    await expect(page.getByText('Flood-Affected Routes').first()).toBeVisible();

    // Navigate to Analytics and verify live store/backend connection works cleanly
    await page.getByRole('link', { name: /Analytics/i }).first().click();
    await expect(page).toHaveURL(/\/analytics/);
    await expect(page.getByLabel('Excel-style data grid')).toBeVisible({ timeout: 10000 });
  });

  test('6. Cross-context Hospital and Command windows sync live through backend WebSocket', async ({ browser }) => {
    const cmdContext = await browser.newContext();
    const hospContext = await browser.newContext();
    const cmdPage = await cmdContext.newPage();
    const hospPage = await hospContext.newPage();

    try {
      await cmdPage.goto('/command');
      await hospPage.goto('/hospital');
      await waitForLiveBadge(cmdPage);
      await waitForLiveBadge(hospPage);

      await hospPage.getByRole('button', { name: 'Accept', exact: true }).first().click();
      await expect(cmdPage.getByText('Accepted ✅').first()).toBeVisible({ timeout: 10000 });
      await expect(cmdPage.getByText('92/100').first()).toBeVisible();
    } finally {
      await cmdContext.close();
      await hospContext.close();
    }
  });

  test('7. Analytics cross-filtering updates KPIs, grid rows, and active_filters chips', async ({ page }) => {
    await page.goto('/analytics');
    await waitForLiveBadge(page);
    await expect(page.getByLabel('Excel-style data grid')).toBeVisible({ timeout: 10000 });

    // Apply condition cross-filter -> stroke
    await page.getByRole('button', { name: 'stroke', exact: true }).click();
    await expect(page.getByText('Active filters:')).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole('button', { name: /condition: stroke/i })).toBeVisible();

    // Add second dimension -> monsoon
    await page.getByRole('button', { name: 'monsoon', exact: true }).click();
    await expect(page.getByRole('button', { name: /cityState: monsoon/i })).toBeVisible({ timeout: 8000 });

    // Clear all filters
    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(page.getByText('Active filters:')).toBeHidden({ timeout: 8000 });
  });

  test('8. Benchmark Lab matches direct backend API and displays honest losing configuration unchanged', async ({ page, request }) => {
    // Obtain judge token for direct API comparison
    const loginRes = await request.post(`${BACKEND_URL}/v1/auth/demo-login`, {
      data: { role: 'judge', actor_id: 'e2e-judge' },
    });
    expect(loginRes.ok()).toBe(true);
    const { access_token } = (await loginRes.json()) as { access_token: string };

    const apiRun = await request.post(`${BACKEND_URL}/v1/benchmark/run`, {
      headers: { Authorization: `Bearer ${access_token}` },
      data: {
        total_cases: 1000,
        prealert_door_saving_min: 3.0,
        true_ready_live_prob: 0.84,
        true_ready_stale_prob: 0.62,
      },
    });
    expect(apiRun.ok()).toBe(true);
    const apiJson = (await apiRun.json()) as {
      policies: { policy: string; meanTimeMin: number }[];
    };
    const expectedAuraMean = apiJson.policies.find((p) => p.policy === 'aura')?.meanTimeMin;
    expect(expectedAuraMean).toBeDefined();

    await page.goto('/benchmark');
    await waitForLiveBadge(page);
    await expect(page.getByText('Benchmark Lab (Backend Engine)')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(`${expectedAuraMean}m`).first()).toBeVisible({ timeout: 15000 });

    // Adverse parameter setting where AURA loses honestly
    const setSlider = async (label: string, value: string) => {
      const slider = page.getByLabel(label);
      await slider.evaluate((el, val) => {
        const input = el as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, val);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    };

    await setSlider('Pre-alert door saving minutes', '-15');
    await setSlider('True live-feed readiness rate', '0.2');

    await page.getByRole('button', { name: /Run 1,000 simulated emergencies/i }).click();
    await expect(page.getByText(/Honest finding:/i)).toBeVisible({ timeout: 20000 });
  });

  test('9. Family page DOM leaks zero medical data or PII and never requests demo-login', async ({ page }) => {
    const authRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/auth/demo-login')) {
        authRequests.push(req.url());
      }
    });

    await page.goto('/track/demo-01');
    await expect(page.getByText('We only show where the patient is going')).toBeVisible({ timeout: 10000 });
    expect(authRequests).toEqual([]);

    const familyText = (await page.locator('main').innerText()).toLowerCase();
    for (const forbidden of ['cardiac', 'stemi', 'cath lab', 'stroke', 'thrombolysis', 'neurologist', '+91', 'aadhaar']) {
      expect(familyText).not.toContain(forbidden);
    }

    // Verify Command Center and Hospital Console never render patient names or phone numbers
    await page.goto('/command');
    await waitForLiveBadge(page);
    const cmdText = await page.locator('main').innerText();
    expect(cmdText).not.toMatch(/\+91[\s-]?\d{5,}/);
    await page.goto('/hospital');
    await waitForLiveBadge(page);
    const hospText = await page.locator('main').innerText();
    expect(hospText).not.toMatch(/\+91[\s-]?\d{5,}/);
  });

  test('10. Deterministic Replay on /chaos produces identical hash (Replay matched ✅)', async ({ page }) => {
    await page.goto('/chaos');
    await waitForLiveBadge(page);

    const replayBtn = page.getByTestId('replay-hash-btn');
    await replayBtn.click();
    await expect(page.getByTestId('replay-status-banner')).toBeVisible({ timeout: 10000 });

    await replayBtn.click();
    await expect(page.getByTestId('replay-status-banner')).toContainText('Replay matched ✅', {
      timeout: 10000,
    });
  });

  test('11. S1-01/S1-02/S1-03 regressions: crew closure, non-duplicated data ages, and replay state reset', async ({
    page,
    request,
  }) => {
    // S1-02: Command Center cards must display true backend ages (40m / 9m) without duplicated "Last confirmed" text
    await page.goto('/command');
    await waitForLiveBadge(page);
    await expect(page.getByText('Last confirmed 40m ago · crew report').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Last confirmed 9m ago · hospital reply').first()).toBeVisible({ timeout: 10000 });
    const cmdText = await page.locator('main').innerText();
    expect(cmdText.toLowerCase()).not.toContain('last confirmed 15m ago · last confirmed');

    // S1-01: Crew Go Now -> Arrived: Ready OK must close case-demo-01 in backend and release holds
    await page.goto('/crew');
    await waitForLiveBadge(page);
    await page.getByRole('button', { name: 'Go Now' }).click();
    await expect(page.getByRole('button', { name: 'En Route' })).toBeVisible({ timeout: 8000 });

    await expect
      .poll(async () => {
        const res = await request.get(`${BACKEND_URL}/v1/cases/case-demo-01`);
        const json = (await res.json()) as { case: { state: string } };
        return json.case.state;
      })
      .toBe('EN_ROUTE');

    await page.getByRole('button', { name: 'Arrived: Ready OK' }).click();

    await expect
      .poll(async () => {
        const res = await request.get(`${BACKEND_URL}/v1/cases/case-demo-01`);
        const json = (await res.json()) as { case: { state: string } };
        return json.case.state;
      })
      .toBe('CLOSED');

    const holdsRes = await request.get(`${BACKEND_URL}/v1/holds?case_id=case-demo-01`);
    const holdsJson = (await holdsRes.json()) as { holds: { status: string }[] };
    expect(holdsJson.holds.some((h) => h.status === 'active')).toBe(false);

    // S1-03: Replay -> Replay (matched) -> Reset -> Replay (new baseline, not stuck on Replay matched ✅)
    await page.goto('/chaos');
    await waitForLiveBadge(page);
    const replayBtn = page.getByTestId('replay-hash-btn');
    await replayBtn.click();
    await expect(page.getByTestId('replay-status-banner')).toBeVisible({ timeout: 10000 });
    await replayBtn.click();
    await expect(page.getByTestId('replay-status-banner')).toContainText('Replay matched ✅', {
      timeout: 10000,
    });

    await page.getByRole('button', { name: /^Reset Scenario$/i }).click();
    await expect(page.getByTestId('replay-status-banner')).toBeHidden({ timeout: 10000 });

    await replayBtn.click();
    await expect(page.getByTestId('replay-status-banner')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('replay-status-banner')).toContainText('Baseline Replay Recorded');
  });
});
