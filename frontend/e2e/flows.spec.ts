import { expect, test, type Page } from '@playwright/test';

async function signInAs(page: Page, label: string) {
  await page.goto('/login');
  await page.getByLabel('Demo user').selectOption({ label });
  await page.getByRole('button', { name: 'Continue as demo user' }).click();
}

test.describe.serial('circulation loop', () => {
  test('member borrows a book, sees it in My loans, and returns it', async ({ page }) => {
    await signInAs(page, 'Chloe Member (member)');
    await expect(page.getByRole('heading', { name: /Hello, Chloe/ })).toBeVisible();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Catalogue' }).click();
    await page.getByLabel('Search books').fill('weekend');
    await expect(page.getByRole('link', { name: 'Weekend Bread' })).toBeVisible();
    await page.getByRole('link', { name: 'Weekend Bread' }).click();
    await page.getByRole('button', { name: 'Borrow' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Borrow' }).click();
    await expect(page.getByText(/Borrowed\. Due/)).toBeVisible();
    await expect(page.getByText('1 of 2 copies available')).toBeVisible();

    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'My loans' }).click();
    await expect(page.getByLabel('Active loans out of three')).toContainText('1 / 3');
    await page.getByRole('button', { name: 'Return' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Return book' }).click();
    await expect(page.getByText('You have no books on loan')).toBeVisible();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'History' }).click();
    await expect(page.getByRole('link', { name: 'Weekend Bread' })).toBeVisible();
  });

  test('member sees why a book cannot be borrowed', async ({ page }) => {
    await signInAs(page, 'Chloe Member (member)');
    await page.goto('/catalogue?availability=unavailable');
    await page.getByRole('link', { name: 'Field Notes on Quiet Rivers' }).first().click();
    await expect(page.getByRole('button', { name: 'Borrow' })).toBeDisabled();
    await expect(page.getByText('All copies are currently on loan.')).toBeVisible();
  });

  test('librarian sees overdue first and returns on behalf of a member', async ({ page }) => {
    await signInAs(page, 'Lena Librarian (librarian)');
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Active loans' }).click();
    const firstRow = page.getByRole('row').nth(1);
    await expect(firstRow).toContainText('Overdue');
    await page.getByRole('button', { name: 'Overdue' }).click();
    await expect(page.getByRole('row')).toHaveCount(2);
    await page.getByRole('button', { name: /Mark The Night Market Mystery returned/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Mark returned' }).click();
    await expect(page.getByText('No overdue loans')).toBeVisible();
  });

  test('librarian adds a book and cannot shrink copies below loans', async ({ page }) => {
    await signInAs(page, 'Lena Librarian (librarian)');
    await page.goto('/books');
    await page.getByRole('button', { name: 'Add book' }).click();
    await page.getByLabel('Title *').fill('E2E Test Volume');
    await page.getByLabel('Author *').fill('Playwright Author');
    await page.getByLabel('Total copies *').fill('2');
    await page.getByRole('button', { name: 'Add book' }).last().click();
    await page.getByLabel('Search books').fill('E2E Test');
    await expect(page.getByRole('link', { name: 'E2E Test Volume' })).toBeVisible();

    await page.getByLabel('Search books').fill('Lantern');
    await page.getByRole('button', { name: 'Edit The Lantern Keeper' }).click();
    await page.getByLabel('Total copies *').fill('0');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('alert')).toContainText('cannot be lower');
  });

  test('member cannot open librarian screens (UI redirect)', async ({ page }) => {
    await signInAs(page, 'Asha Member (member)');
    await page.goto('/loans');
    await expect(page).toHaveURL(/\/home$/);
  });
});

test('@responsive deep link reload and layout', async ({ page }) => {
  await signInAs(page, 'Asha Member (member)');
  await page.goto('/my-loans');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'My loans' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  for (const b of await page.getByRole('button', { name: 'Return' }).all()) {
    const box = await b.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(36);
  }
});

test('keyboard: skip link and visible focus', async ({ page }) => {
  await signInAs(page, 'Asha Member (member)');
  await expect(page.getByRole('heading', { name: /Hello/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /Hello/ })).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});
