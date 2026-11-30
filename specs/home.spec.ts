import { test, expect } from '@playwright/test';

test('homepage complies with charity requirements', async ({ page }) => {
  await page.goto('/');

  // Verify Website and Email
  await expect(page.locator('a[href="https://mercywelfaretrust.com"]')).toBeVisible();
  await expect(page.locator('a[href="mailto:info@mercywelfaretrust.com"]')).toBeVisible();
  
  // Verify preview target
  await expect(page.getByText('Temporary checking preview target: Google Sites')).toBeVisible();

  // Content retrieval for PII/Address check
  const content = await page.innerText('body');

  // Regex for UK Postcodes (simplified pattern)
  const ukPostcodeRegex = /[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}/i;
  
  // Check for forbidden PII/Address patterns
  // Note: We check for common markers of UK addresses that were not permitted
  const forbiddenPatterns = [
    /\d+\s+[a-zA-Z\s]+(Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Close|Cl|Place|Pl)/i,
  ];

  expect(content).not.toMatch(ukPostcodeRegex);
  for (const pattern of forbiddenPatterns) {
    expect(content).not.toMatch(pattern);
  }
