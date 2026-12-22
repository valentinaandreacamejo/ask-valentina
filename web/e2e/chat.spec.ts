import { expect, test, type Page } from '@playwright/test';

/** Questions carry the test's id, so tests running in parallel don't mix in the fake API's log. */
let id: string;

const field = (page: Page) => page.getByRole('textbox', { name: 'La tua domanda' });
const panel = (page: Page) => page.getByRole('dialog', { name: 'Ask Valentina' });

async function ask(page: Page, question: string) {
  await field(page).fill(question);
  await page.getByRole('button', { name: 'Invia' }).click();
}

async function apiLog(page: Page, question: string) {
  const response = await page.request.get('http://localhost:3100/log', { params: { question } });
  return (await response.json()) as { requests: number; aborted: boolean } | null;
}

test.beforeEach(async ({ page }, info) => {
  id = info.testId;
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Chiedi del lavoro di Valentina' }).click();
  await expect(panel(page)).toBeVisible();
});

test('a normal conversation', async ({ page }) => {
  await page.getByRole('button', { name: 'Con quali tecnologie lavora?' }).click();
  await expect(panel(page).getByRole('article')).toContainText('Risposta 1: è così.');
  await expect(panel(page).getByText('Demo', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /example\.com\/cv/ })).toHaveAttribute(
    'href',
    'https://example.com/cv',
  );

  // The second question carries the first exchange with it.
  await field(page).fill(`E poi? ${id}`);
  await field(page).press('Enter');
  await expect(panel(page).getByRole('article').nth(1)).toContainText('Risposta 2: è così.');
  await expect(field(page)).toHaveValue('');
});

test('stop keeps the partial text and aborts the request', async ({ page }) => {
  const question = `[slow] ${id}`;
  await ask(page, question);
  await expect(panel(page).getByRole('article')).toContainText('The beginning of a long answer');

  await page.getByRole('button', { name: 'Ferma' }).click();
  await expect(panel(page).getByRole('article')).toContainText('Interrotta');
  await expect(panel(page).getByRole('article')).toContainText('The beginning of a long answer');
  await expect(page.getByRole('button', { name: 'Ferma' })).toBeHidden();
  await expect(field(page)).toBeFocused();
  // Not only hidden: the server saw the connection close.
  await expect.poll(async () => (await apiLog(page, question))?.aborted).toBe(true);
});

test('a new question cancels the one in progress', async ({ page }) => {
  const slow = `[slow] ${id}`;
  await ask(page, slow);
  await expect(panel(page).getByRole('article')).toContainText('The beginning of a long answer');
  await ask(page, `Altra domanda ${id}`);

  // "Risposta 1": the interrupted exchange was not sent as history.
  await expect(panel(page).getByRole('article').nth(1)).toContainText('Risposta 1: è così.');
  await expect.poll(async () => (await apiLog(page, slow))?.aborted).toBe(true);
});

test('an error can be retried by hand', async ({ page }) => {
  const question = `[fail] ${id}`;
  await ask(page, question);
  await expect(page.getByRole('alert')).toContainText('Qualcosa è andato storto');
  expect((await apiLog(page, question))?.requests).toBe(1);

  await page.getByRole('button', { name: 'Riprova' }).click();
  await expect(panel(page).getByRole('article')).toContainText('Risposta 1: è così.');
  await expect(page.getByRole('alert')).toBeEmpty();
  await expect(panel(page).getByRole('article')).toHaveCount(1);
});

test('a 503 is retried automatically', async ({ page }) => {
  const question = `[busy] ${id}`;
  await ask(page, question);
  await expect(panel(page).getByRole('article')).toContainText('Risposta 1: è così.');
  await expect(page.getByRole('alert')).toBeEmpty();
  expect((await apiLog(page, question))?.requests).toBe(2);
});

test('a 429 says how long to wait and is never retried', async ({ page }) => {
  const question = `[limit] ${id}`;
  await ask(page, question);
  await expect(page.getByRole('alert')).toContainText('Riprova tra circa 10 minuti');
  await expect(page.getByRole('button', { name: 'Riprova' })).toBeHidden();
  await page.waitForTimeout(1_500); // Longer than the first automatic retry.
  expect((await apiLog(page, question))?.requests).toBe(1);
});

test('the keyboard is enough', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Physical keyboard');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(`Ciao ${id}`);
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('article')).toContainText('Risposta 1');

  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Chiedi del lavoro' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('article')).toContainText('Risposta 1');
});

test('on a phone the page behind is inert, and nothing scrolls sideways', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Phone layout');
  await expect(page.getByRole('button', { name: 'Chiedi del lavoro' })).toHaveCount(0);
  await expect(field(page)).not.toBeFocused();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
