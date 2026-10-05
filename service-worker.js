/** V66 retires the old offline application/data cache. Page and data use network. */
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(
 caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('georisk-sc-')).map(k=>caches.delete(k)))).then(()=>self.clients.claim())
));
// No fetch handler: deployment updates and all application requests reach the server.
