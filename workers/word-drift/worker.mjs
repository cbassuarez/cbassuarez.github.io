const mount = '/labs/word-drift';
const local = 'http://127.0.0.1:4310';
const post = new Set(['/api/round', '/api/nudge', '/api/skip', '/api/share-media']);
const cardImages = new Set(['/social/result.png', '/social/daily.png']);

function failure(message, status) {
  return Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function asset(env, url, request) {
  if (url.pathname.endsWith('/')) url.pathname += 'index.html';
  url.search = '';
  return env.ASSETS.fetch(new Request(url, { method: request.method, headers: {
    Accept: request.headers.get('Accept') || '*/*',
  } }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === mount || url.pathname === mount + '/about') {
      url.pathname += '/';
      return Response.redirect(url, 308);
    }
    if (!url.pathname.startsWith(mount + '/')) return failure('Page not found.', 404);
    const path = url.pathname.slice(mount.length);
    const read = request.method === 'GET' || request.method === 'HEAD';
    const home = path === '/' || path === '/index.html';
    const api = path.startsWith('/api/');
    if (api) {
      if (!(post.has(path) ? request.method === 'POST'
        : read && (path === '/api/status' || /^\/api\/round\/[a-f0-9]{32}$/.test(path)))) {
        return failure('Unknown game request.', 404);
      }
    } else if (!read) {
      return failure('Use GET or HEAD.', 405);
    } else if (!home && !cardImages.has(path)) {
      url.pathname = path;
      return asset(env, url, request);
    }
    const headers = new Headers();
    let body;
    if (request.method === 'POST') {
      if (request.headers.get('Origin') !== url.origin) return failure('Open this game to play.', 403);
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) {
        return failure('Expected JSON.', 415);
      }
      const limit = path === '/api/share-media' ? 2048 : 4096;
      const size = request.headers.get('Content-Length');
      if (size && Number(size) > limit) return failure('Request too large.', 413);
      const chunks = [];
      let length = 0;
      for await (const chunk of request.body || []) {
        length += chunk.length;
        if (length > limit) return failure('Request too large.', 413);
        chunks.push(chunk);
      }
      body = await new Blob(chunks).arrayBuffer();
      headers.set('Content-Type', 'application/json');
    }
    const visitor = /(?:^|;\s*)word_drift_daily=([0-9a-f]{32})(?:;|$)/.exec(request.headers.get('Cookie') || '');
    if (api && visitor) headers.set('Cookie', 'word_drift_daily=' + visitor[1]);
    // Send only this game's traffic to its private loopback service on tvplex.
    const endpoint = new URL(local);
    endpoint.pathname = path;
    endpoint.search = url.search;
    try {
      const upstream = await env.GAME.fetch(new Request(endpoint, {
        method: read ? 'GET' : 'POST', headers, body, redirect: 'manual',
      }));
      if (upstream.status < 500 || !home) {
        const out = new Headers({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
        for (const key of ['Content-Type', 'Content-Disposition', 'Set-Cookie', 'Retry-After']) {
          if (upstream.headers.has(key)) out.set(key, upstream.headers.get(key));
        }
        out.set('Cache-Control', api || home ? 'no-store' : 'public, max-age=3600');
        return new Response(request.method === 'HEAD' ? null : upstream.body, { status: upstream.status, headers: out });
      }
    } catch {
      if (!home) return failure('The round server is reconnecting. Try again shortly.', 503);
    }
    url.pathname = '/index.html';
    return asset(env, url, request);
  }
};
