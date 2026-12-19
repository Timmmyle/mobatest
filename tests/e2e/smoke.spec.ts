import { expect, test } from '@playwright/test';

test('client connects to a MatchRoom', async ({ page }) => {
  await page.goto('/?menu=0');
  await expect(page.getByTestId('net-status')).toContainText('Connected to room', { timeout: 15_000 });
  // Phaser canvas is mounted.
  await expect(page.locator('#game canvas')).toBeVisible();
});
