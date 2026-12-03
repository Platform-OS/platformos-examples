# platformos-examples

1. Install [pos-cli](https://github.com/mdyd-dev/pos-cli) via `npm i -g @platformos/pos-cli`.

2. Add environment for url https://nearme-example.staging.oregon.platform-os.com using your partner portal credentials

3. Start syncing

## Cache tests

`modules/caches/tests/index.spec.ts` (Playwright project `caches`) checks on a real instance that page `dynamic_cache` and the `{% cache %}` tag behave as documented. The platform repo cannot test this: action caching is off in its test environment.

Contract pinned:

- Page `dynamic_cache` ([docs](https://documentation.platformos.com/best-practices/backend-performance/dynamic-cache)):
  - positive `expire`: cached for that many seconds, with or without `key` (without `key` the cache is per URL, query string included);
  - `key` with `expire` 0, negative or missing: cached with no time limit, until the page or the app is updated;
  - no `key` and no positive `expire`: not cached.
- `{% cache %}` tag ([docs](https://documentation.platformos.com/api-reference/liquid/platformos-tags#cache)): a positive `expire` (a number or a numeric string) caches for that many seconds, and no `expire` caches for the platform default; `0`, a negative value, `false` or anything that is not a number (e.g. `'30s'`) renders the block uncached.

How they decide: the fixture pages in `modules/caches/public/views/pages/cache-tests/` print `<run id>:<random string>`. The same value on a second request means the response came from the cache; a new value means it was rendered again. Each test uses a new run id, which is part of every cache key, so entries left by earlier runs never answer. The suite skips on protected (production) instances, because each run leaves a few cache entries with no time limit.

Run against an instance (the fixture pages must be deployed there first):

```
pos-cli deploy <env>
MPKIT_URL=https://<instance>/ npx playwright test --project caches
```

In CI, `tools/end-user-test-suite` starts this repo's Jenkins job after each platform build: against https://examples.ps-01-platformos.com (TARGET=ps) after `release-candidate-ps`, and against the legacy staging instance after `release-candidate`. A failed run is posted to Slack.
