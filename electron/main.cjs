const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

const isDev = !app.isPackaged;
let mainWindow;

function accountFile() {
  return path.join(app.getPath('userData'), 'accounts.json');
}

async function readAccounts() {
  try {
    const raw = await fs.readFile(accountFile(), 'utf8');
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value : [];
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
}

async function writeAccounts(accounts) {
  const file = accountFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  await fs.writeFile(temp, JSON.stringify(accounts, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(temp, file);
}

function registerIpc() {
  ipcMain.handle('accounts:list', () => readAccounts());
  ipcMain.handle('accounts:add', async (_event, input) => {
    const name = String(input?.name || '').trim();
    const host = String(input?.host || '').trim();
    const port = Number(input?.port ?? 25565);
    const version = String(input?.version || '1.21.11').trim();
    if (!version || version.length > 24) throw new Error('Enter a valid Minecraft version.');
    if (!name || name.length > 40) throw new Error('Account label must be 1–40 characters.');
    if (!host || host.length > 253 || /[\s/]/.test(host)) throw new Error('Enter a valid server host name or IP.');
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be between 1 and 65535.');
    const accounts = await readAccounts();
    const account = { id: crypto.randomUUID(), name, host, port, version, status: 'offline', createdAt: new Date().toISOString() };
    accounts.push(account);
    await writeAccounts(accounts);
    return account;
  });
  ipcMain.handle('accounts:remove', async (_event, id) => {
    const accounts = await readAccounts();
    await writeAccounts(accounts.filter(account => account.id !== id));
    return true;
  });
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, packaged: app.isPackaged }));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#0b0e14',
    title: 'MC Auto Base Finder',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.removeMenu();
  if (isDev) mainWindow.loadURL('http://127.0.0.1:5173');
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
