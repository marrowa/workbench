self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const target = windows.find(client => client.url.startsWith(self.registration.scope));
    if (target) {
      await target.focus();
      target.postMessage({taskId: event.notification.data?.taskId});
    } else {
      await self.clients.openWindow(url.href);
    }
  })());
});
