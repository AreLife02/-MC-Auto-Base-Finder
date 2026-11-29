// Windows desktop notifications for important events. Delivery failures never
// affect scanning; the in-app feed and Discord remain the primary channels.
const NOTIFY_TYPES = new Set(['target-found', 'region-alert']);
const MIN_GAP_MS = 5000;

function shouldNotify(event) {
  if (!event || typeof event !== 'object') return false;
  return NOTIFY_TYPES.has(event.type) || event.level === 'error';
}

function createDesktopNotifier({ NotificationClass, onClick, now = () => Date.now() }) {
  let lastShownAt = Number.NEGATIVE_INFINITY;
  const seen = new Set();
  return function notify(event) {
    try {
      if (!NotificationClass || !shouldNotify(event)) return false;
      if (typeof NotificationClass.isSupported === 'function' && !NotificationClass.isSupported()) return false;
      const key = String(event.id || '') || String(event.type) + '|' + String(event.title) + '|' + String(event.detail);
      if (seen.has(key)) return false;
      const time = now();
      if (time - lastShownAt < MIN_GAP_MS) return false;
      seen.add(key);
      if (seen.size > 500) seen.delete(seen.values().next().value);
      lastShownAt = time;
      const toast = new NotificationClass({
        title: String(event.title || 'MC Auto Base Finder').slice(0, 100),
        body: String(event.detail || '').slice(0, 250)
      });
      if (typeof onClick === 'function' && typeof toast.on === 'function') toast.on('click', () => { try { onClick(event); } catch {} });
      toast.show();
      return true;
    } catch { return false; }
  };
}

module.exports = { shouldNotify, createDesktopNotifier, MIN_GAP_MS };
