const { test, expect } = require('@playwright/test');

const GOOGLE = /googletagmanager\.com|google-analytics\.com/;

test('a local machine sends nothing to Google Analytics', async ({ page }) => {
  const requests = [];
  page.on('request', (request) => {
    if (GOOGLE.test(request.url())) requests.push(request.url());
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(requests).toEqual([]);
});

test('the public host loads the Google tag', async ({ page, request }) => {
  const html = await (await request.get('/')).text();
  let tagRequests = 0;
  // Serve the same document under the public hostname; nothing else is needed.
  await page.route('https://sanmouyanwu.com/**', (route) =>
    route.request().url() === 'https://sanmouyanwu.com/'
      ? route.fulfill({ contentType: 'text/html', body: html })
      : route.abort()
  );
  await page.route(GOOGLE, (route) => {
    tagRequests += 1;
    return route.abort();
  });

  await page.goto('https://sanmouyanwu.com/');
  await expect.poll(() => tagRequests).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.dataLayer.length)).toBe(2);
});
