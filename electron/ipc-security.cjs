const DEV_RENDERER_URL = 'http://127.0.0.1:5173';

function isTrustedIpcSender(event, webContents, packagedRendererUrl, isDev = false) {
  if (!event || !webContents || event.sender !== webContents) return false;
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) return false;
  const url = typeof frame.url === 'string' ? frame.url : '';
  if (isDev) return url === DEV_RENDERER_URL || url.startsWith(DEV_RENDERER_URL + '/');
  return url === packagedRendererUrl;
}

function isTrustedNavigationUrl(navigationUrl, packagedRendererUrl, isDev = false) {
  if (typeof navigationUrl !== 'string') return false;
  if (isDev) return navigationUrl === DEV_RENDERER_URL || navigationUrl.startsWith(DEV_RENDERER_URL + '/');
  return navigationUrl === packagedRendererUrl;
}

function isValidAccountId(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

module.exports = { DEV_RENDERER_URL, isTrustedIpcSender, isTrustedNavigationUrl, isValidAccountId };
