import { rosterResponse, rosterStatusResponse, playerStatsResponse } from './roster-service.js';

/** Assets are generated from the same Vite build as this Worker. */
export function createWorker(assets, { revision = 'unknown' } = {}) {
  // Never expose arbitrary environment values in response headers or HTML.
  const buildRevision = typeof revision === 'string' && /^[0-9a-f]{7,40}$/i.test(revision)
    ? revision.toLowerCase() : 'unknown';
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
      if (url.pathname === '/api/version') {
        return new Response(request.method === 'HEAD' ? null : JSON.stringify({ revision: buildRevision }), {
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        });
      }
      if (url.pathname === '/api/roster-status') {
        if (request.method === 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
        return rosterStatusResponse(env);
      }
      if (url.pathname === '/api/squads') {
        if (request.method === 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
        return rosterResponse(env);
      }
      if (url.pathname === '/api/player-stats') {
        if (request.method === 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
        return playerStatsResponse(env,{url:request.url});
      }
      if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      const asset = assets[path];
      if (!asset) return new Response('Not found', { status: 404 });
      return new Response(request.method === 'HEAD' ? null : asset.body, {
        headers: {
          'Content-Type': asset.type, 'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
          'X-Content-Type-Options': 'nosniff',
          ...(path === '/index.html' ? { 'X-Hyperfootball-Revision': buildRevision } : {}),
        },
      });
    },
  };
}
