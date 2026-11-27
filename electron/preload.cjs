const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mcFinder', {
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  addAccount: input => ipcRenderer.invoke('accounts:add', input),
  removeAccount: id => ipcRenderer.invoke('accounts:remove', id),
  updateAccount: (id, input) => ipcRenderer.invoke('accounts:update', id, input),
  duplicateAccount: id => ipcRenderer.invoke('accounts:duplicate', id),
  getProfileSettings: id => ipcRenderer.invoke('accounts:settings:get', id),
  setProfileSettings: (id, settings) => ipcRenderer.invoke('accounts:settings:set', id, settings),
  setProfileServerPassword: (id, password) => ipcRenderer.invoke('accounts:secret:set', id, password),
  getProfileSecretStatus: id => ipcRenderer.invoke('accounts:secret:status', id),
  setRtpCommand: (id, command) => ipcRenderer.invoke('accounts:set-rtp-command', id, command),
  setDiscordWebhook: (id, webhook) => ipcRenderer.invoke('accounts:set-discord-webhook', id, webhook),
  startBot: id => ipcRenderer.invoke('bot:start', id),
  stopBot: id => ipcRenderer.invoke('bot:stop', id),
  sendChat: (id, message) => ipcRenderer.invoke('bot:send', id, message),
  getChatHistory: id => ipcRenderer.invoke('bot:history', id),
  getTargets: () => ipcRenderer.invoke('targets:list'),
  searchTargets: filters => ipcRenderer.invoke('targets:search', filters),
  getRegions: () => ipcRenderer.invoke('regions:list'),
  getEvents: filters => ipcRenderer.invoke('events:list', filters),
  startExploration: (id, options) => ipcRenderer.invoke('exploration:start', id, options),
  stopExploration: id => ipcRenderer.invoke('exploration:stop', id),
  getExplorationState: id => ipcRenderer.invoke('exploration:state', id),
  startRtpDiscovery: id => ipcRenderer.invoke('rtp:start-discovery', id),
  cancelRtp: id => ipcRenderer.invoke('rtp:cancel', id),
  getRtpState: id => ipcRenderer.invoke('rtp:state', id),
  startDiscovery: id => ipcRenderer.invoke('discovery:start', id),
  stopDiscovery: id => ipcRenderer.invoke('discovery:stop', id),
  openMicrosoftLink: () => ipcRenderer.invoke('auth:open-microsoft'),
  copyText: value => ipcRenderer.invoke('clipboard:write', value),
  onAppEvent: callback => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('app:event', listener);
    return () => ipcRenderer.removeListener('app:event', listener);
  },
  onBotEvent: callback => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('bot:event', listener);
    return () => ipcRenderer.removeListener('bot:event', listener);
  },
  getAppInfo: () => ipcRenderer.invoke('app:info')
});
