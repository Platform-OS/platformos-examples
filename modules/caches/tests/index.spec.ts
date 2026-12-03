import { test, expect, APIRequestContext } from '@playwright/test';

// Pins the documented cache contract on a real stack. The platform repo cannot test it (action caching
// is off in its test environment), and two cache bugs reached PS production unnoticed: a page or tag with
// expire 0 handed Redis `SET ... PX 0`, which Redis refuses, so nothing was cached; then a fix stopped
// caching "key + expire 0" pages at all, against the documentation.
//
//   Page dynamic_cache: https://documentation.platformos.com/best-practices/backend-performance/dynamic-cache
//   {% cache %} tag:    https://documentation.platformos.com/api-reference/liquid/platformos-tags#cache
//
// Every fixture (modules/caches/public/views/pages/cache-tests/) prints `<run id>:<random string>`. The same
// value on a second request means the response came from the cache; a new value means it was rendered again.
// Each test uses a new run id, which is part of every cache key (the page key, the URL of a page without a
// key, the tag key), so an entry left by an earlier run can never answer, and the printed run id proves that
// the response was rendered for this run.
//
// Skipped on protected (production) instances: every run leaves a few cache entries with no time limit, and
// the legacy production stacks may run a platform version older than the contract pinned here.
const protectedInstance = process.env.PROTECTED_INSTANCE === 'true';
const PROTECTED_REASON = 'Leaves cache entries with no time limit; skipped on protected (production) instances';

const FIXTURES = '/cache-tests';

function newRunId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Requests a fixture page and returns what its data-test=<name> element shows.
async function rendered(request: APIRequestContext, fixture: string, run: string, name = 'rendered'): Promise<string> {
  const url = `${FIXTURES}/${fixture}?run=${run}`;
  const response = await request.get(url);
  expect(response.status(), `GET ${url}`).toBe(200);
  // A CDN hit would look exactly like a platform cache hit.
  expect(response.headers()['cf-cache-status'], `GET ${url} was answered by the CDN cache`).not.toBe('HIT');

  const html = await response.text();
  expect(html, `GET ${url}`).not.toContain('Liquid Error');
  const value = html.match(new RegExp(`data-test="${name}">([^<]*)<`))?.[1];
  expect(value, `GET ${url}: no data-test="${name}" element`).toBeDefined();
  expect(value!.startsWith(`${run}:`), `GET ${url}: "${name}" shows "${value}", not a render for run ${run}`).toBe(true);
  return value!;
}

test.describe('Page dynamic_cache', () => {
  test.skip(protectedInstance, PROTECTED_REASON);

  const cached: [string, string][] = [
    ['key + positive expire', 'page-key-expire-60'],
    ['key + expire 0 (no time limit)', 'page-key-expire-0'],
    ['key + negative expire (no time limit)', 'page-key-expire-negative'],
    ['key, no expire (no time limit)', 'page-key-no-expire'],
    ['no key + positive expire (cached per URL)', 'page-url-expire-60'],
  ];

  for (const [name, fixture] of cached) {
    test(`${name}: cached`, async ({ request }) => {
      const run = newRunId();
      const first = await rendered(request, fixture, run);
      const second = await rendered(request, fixture, run);
      expect(second, 'the second request should be served from the cache').toBe(first);
    });
  }

  const notCached: [string, string][] = [
    ['no key + expire 0', 'page-url-expire-0'],
    ['no key + negative expire', 'page-url-expire-negative'],
  ];

  for (const [name, fixture] of notCached) {
    test(`${name}: not cached`, async ({ request }) => {
      const run = newRunId();
      const first = await rendered(request, fixture, run);
      const second = await rendered(request, fixture, run);
      expect(second, 'the second request should be rendered again').not.toBe(first);
    });
  }

  test('key + expire 5: rendered again once 5 seconds have passed', async ({ request }) => {
    const run = newRunId();
    const first = await rendered(request, 'page-key-expire-5', run);
    expect(await rendered(request, 'page-key-expire-5', run), 'within 5 seconds: from the cache').toBe(first);
    await sleep(6500);
    expect(await rendered(request, 'page-key-expire-5', run), 'after 5 seconds: rendered again').not.toBe(first);
  });
});

test.describe('{% cache %} tag', () => {
  test.skip(protectedInstance, PROTECTED_REASON);

  const cached: [string, string][] = [
    ['expire: 60 (number)', 'number'],
    ["expire: '60' (numeric string)", 'numeric-string'],
    ['no expire (platform default)', 'default'],
  ];

  for (const [name, block] of cached) {
    test(`${name}: cached`, async ({ request }) => {
      const run = newRunId();
      const first = await rendered(request, 'tag', run, block);
      const second = await rendered(request, 'tag', run, block);
      expect(second, 'the second request should be served from the cache').toBe(first);
    });
  }

  const notCached: [string, string][] = [
    ['expire: 0', 'zero'],
    ['expire: -60', 'negative'],
    ['expire: false', 'false'],
    ["expire: '30s' (not a number)", 'not-a-number'],
  ];

  for (const [name, block] of notCached) {
    test(`${name}: not cached`, async ({ request }) => {
      const run = newRunId();
      const first = await rendered(request, 'tag', run, block);
      const second = await rendered(request, 'tag', run, block);
      expect(second, 'the second request should be rendered again').not.toBe(first);
    });
  }

  test('expire: 5: rendered again once 5 seconds have passed', async ({ request }) => {
    const run = newRunId();
    const first = await rendered(request, 'tag', run, 'short');
    expect(await rendered(request, 'tag', run, 'short'), 'within 5 seconds: from the cache').toBe(first);
    await sleep(6500);
    expect(await rendered(request, 'tag', run, 'short'), 'after 5 seconds: rendered again').not.toBe(first);
  });
});
