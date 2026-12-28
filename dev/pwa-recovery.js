// Development only: an older project can leave a worker controlling this port.
// Never clear localStorage or caches here: orders must remain on the device.
export function developmentPwaRecovery() {
  let base = '/';
  const recoveryScript = (forceReload = false) => `
    (async () => {
      let removed = false;
      if ('serviceWorker' in navigator) {
        const scope = new URL(${JSON.stringify(base)}, location.origin).href;
        const registrations = await navigator.serviceWorker.getRegistrations();
        const results = await Promise.all(registrations
          .filter(registration => registration.scope === scope)
          .map(registration => registration.unregister()));
        removed = results.some(Boolean);
      }
      if (${forceReload} || removed) location.reload();
    })().catch(error => console.warn('Development worker recovery failed', error));
  `;

  return {
    name: 'delve-development-worker-recovery',
    apply: 'serve',
    configResolved(config) { base = config.base; },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        const legacyEntry = pathname === `${base}src/main.tsx`;
        const worker = request.headers['service-worker'] === 'script'
          || [`${base}sw.js`, `${base}service-worker.js`, `${base}dev-sw.js`].includes(pathname);
        if (!legacyEntry && !worker) return next();

        response.statusCode = 200;
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.setHeader('Cache-Control', 'no-store');
        if (legacyEntry) {
          // A cached HTML document may still request the previous project's entry.
          response.end(recoveryScript(true));
        } else {
          response.setHeader('Service-Worker-Allowed', base);
          response.end(`
            self.addEventListener('install', () => self.skipWaiting());
            self.addEventListener('activate', event => event.waitUntil((async () => {
              await self.registration.unregister();
              const windows = await self.clients.matchAll({ type: 'window' });
              await Promise.all(windows.map(client => client.navigate(client.url)));
            })()));
          `);
        }
      });
    },
    transformIndexHtml() {
      return [{ tag: 'script', children: recoveryScript(), injectTo: 'head-prepend' }];
    },
  };
}
