import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cors from 'cors';
import { buildCorsOptions } from './cors-options.js';

const NETLIFY = 'https://balkan-explorer.netlify.app';

// Sends the same preflight a browser sends before creating a trip.
async function preflight(options, origin) {
  const app = express();
  app.use(cors(buildCorsOptions(options)));
  app.post('/api/trips/create-fast', (_req, res) => res.json({ ok: true }));
  const server = app.listen(0);
  try {
    await new Promise(r => server.once('listening', r));
    const res = await fetch(`http://localhost:${server.address().port}/api/trips/create-fast`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    });
    return { status: res.status, allow: res.headers.get('access-control-allow-origin') };
  } finally {
    server.close();
  }
}

test('production allows the live domain even when FRONTEND_URL is outdated or missing', async () => {
  for (const frontendUrl of [NETLIFY, undefined, '']) {
    for (const origin of ['https://balkan-explorer.site', 'https://www.balkan-explorer.site']) {
      assert.deepEqual(await preflight({ frontendUrl, isProd: true }, origin), { status: 204, allow: origin });
    }
  }
});

test('production allows every FRONTEND_URL origin, ignoring spaces and trailing slashes', async () => {
  const frontendUrl = `${NETLIFY}/, https://preview.example.com`;
  for (const origin of [NETLIFY, 'https://preview.example.com']) {
    assert.equal((await preflight({ frontendUrl, isProd: true }, origin)).allow, origin);
  }
});

test('production refuses other sites, look-alikes and localhost without a 500', async () => {
  for (const origin of ['https://evil.com', 'https://balkan-explorer.site.evil.com', 'http://balkan-explorer.site', 'http://localhost:5173']) {
    const { status, allow } = await preflight({ isProd: true }, origin);
    assert.equal(allow, null);
    assert.ok(status < 500, `${origin} got ${status}`);
  }
});

test('development allows any localhost port only', async () => {
  assert.equal((await preflight({}, 'http://localhost:5174')).allow, 'http://localhost:5174');
  assert.equal((await preflight({}, 'https://evil.com')).allow, null);
});
