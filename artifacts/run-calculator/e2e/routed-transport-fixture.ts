import { test as base } from "@playwright/test";

/**
 * Only synthetic HTTP-response tests use this fixture. WebKit service-worker
 * fetches can bypass page.route, silently sending a real request instead of the
 * deliberate rejection or fixture response. Keep Chromium's existing policy,
 * and never apply this fixture to service-worker/PWA lifecycle coverage.
 */
export function testForRoutedTransport(titles?: readonly string[]) {
  return base.extend({
    serviceWorkers: async ({ browserName, serviceWorkers }, use, testInfo) => {
      const routedCase = !titles || titles.includes(testInfo.title);
      await use(browserName === "webkit" && routedCase ? "block" : serviceWorkers);
    },
  });
}
