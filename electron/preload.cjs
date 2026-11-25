const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mcFinder', {
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  addAccount: input => ipcRenderer.invoke('accounts:add', input),
  removeAccount: id => ipcRenderer.invoke('accounts:remove', id),
  getAppInfo: () => ipcRenderer.invoke('app:info')
});
