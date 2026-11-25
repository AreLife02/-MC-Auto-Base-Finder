const DEV_RENDERER_URL = 'http://127.0.0.1:5173';

function isTrustedIpcSender(event, webContents, packagedRendererUrl, isDev = false) {
  if (!event || !webContents || event.sender !== webContents) return false;
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) return false;
  const url = typeof frame.url === 'string' ? frame.url : '';
  if (isDev) return url === DEV_RENDERER_URL || url.startsWith(DEV_RENDERER_URL + '/');
  return url === packagedRendererUrl;
}

module.exports = { DEV_RENDERER_URL, isTrustedIpcSender };
