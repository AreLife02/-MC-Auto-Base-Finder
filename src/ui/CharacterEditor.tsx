import { useEffect, useState, type FormEvent } from 'react';

type Tab = 'general' | 'login' | 'automation' | 'connection' | 'notifications' | 'advanced';
type Props = { account?: AccountProfile; onClose: () => void; onSaved: (account: AccountProfile) => void };
const freshSettings = (): CharacterSettings => ({
  version: 1,
  login: { autoLogin: false, loginCommand: '/login {password}', autoRegister: false, registerCommand: '/register {password} {password}', transferMode: 'none', transferCommand: '', secondMenuTarget: '', commandDelayMs: 1500, slowLogin: true, extraAfkCommands: [] },
  automation: { antiAfk: false, antiAfkIntervalSeconds: 45, autoEat: false, autoClicker: false, autoCommands: false, aiChat: false, movementAntiAfk: false, movementAntiAfkIntervalSeconds: 60, movementAntiAfkDurationMs: 700 },
  connection: { autoReconnect: true, autoRespawn: false, reconnectDelaySeconds: 5, maxReconnectAttempts: 5, lowPowerMode: false, customOptions: {} },
  notifications: { offlineAfter60Seconds: true, lowHealth: false, lowHealthThreshold: 6, privateMessage: false, nearbyPlayer: false, pauseOnVerification: true, stopWhenPlayerNearby: false },
  advanced: { group: 'Default', notes: '' }
});

export default function CharacterEditor({ account, onClose, onSaved }: Props) {
  const [tab, setTab] = useState<Tab>('general');
  const [name, setName] = useState(account?.name || '');
  const [host, setHost] = useState(account?.host || '');
  const [port, setPort] = useState(String(account?.port || 25565));
  const [version, setVersion] = useState(account?.version || '1.21.11');
  const [authType, setAuthType] = useState<'offline' | 'microsoft'>(account?.authType || 'offline');
  const [username, setUsername] = useState(account?.username || '');
  const [password, setPassword] = useState('');
  const [passwordConfigured, setPasswordConfigured] = useState(false);
  const [clearPassword, setClearPassword] = useState(false);
  const [passwordEncryptionAvailable, setPasswordEncryptionAvailable] = useState(false);
  const [settings, setSettings] = useState<CharacterSettings>(freshSettings);
  const [settingsLoaded, setSettingsLoaded] = useState(!account);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!account) return;
    let active = true;
    window.mcFinder.getProfileSettings(account.id)
      .then(saved => { if (active) setSettings(saved); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); })
      .finally(() => { if (active) setSettingsLoaded(true); });
    window.mcFinder.getProfileSecretStatus(account.id)
      .then(secret => {
        if (!active) return;
        setPasswordConfigured(secret.configured);
        setPasswordEncryptionAvailable(secret.encryptionAvailable);
      }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [account?.id]);

  function patch<K extends Exclude<keyof CharacterSettings, 'version'>>(section: K, value: Partial<CharacterSettings[K]>) {
    setSettings(current => ({ ...current, [section]: { ...current[section], ...value } } as CharacterSettings));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true); setError('');
    let newlyCreatedId = '';
    try {
      const input = { name: name.trim(), host: host.trim(), port: Number(port), version: version.trim(), authType, ...(authType === 'offline' ? { username: username.trim() } : {}) };
      const saved = account ? await window.mcFinder.updateAccount(account.id, input) : await window.mcFinder.addAccount(input);
      if (!account) newlyCreatedId = saved.id;
      await window.mcFinder.setProfileSettings(saved.id, settings);
      if (password) {
        if (account && !passwordEncryptionAvailable) throw new Error('Windows secure storage is unavailable. The server password was not saved.');
        await window.mcFinder.setProfileServerPassword(saved.id, password);
      } else if (clearPassword) {
        await window.mcFinder.setProfileServerPassword(saved.id, '');
      }
      onSaved(saved);
    } catch (reason) {
      if (newlyCreatedId) await window.mcFinder.removeAccount(newlyCreatedId).catch(() => false);
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setSaving(false); }
  }
  const field = (label: string, value: string | number, onChange: (value: string) => void, placeholder = '') =>
    <label className="editor-field"><span>{label}</span><input value={String(value)} onChange={event => onChange(event.target.value)} placeholder={placeholder}/></label>;
  const toggle = (label: string, checked: boolean, onChange: (value: boolean) => void) =>
    <label className="editor-toggle"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)}/><span>{label}</span></label>;

  return <div className="modal-backdrop"><form className="modal character-editor" onSubmit={save}>
    <div className="eyebrow">CHARACTER PROFILE</div>
    <h2>{account ? 'Edit character' : 'Create character'}</h2>
    <div className="type-switch small editor-tabs">
      {(['general','login','automation','connection','notifications','advanced'] as Tab[]).map(item => <button type="button" key={item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)}>{({ general: 'General', login: 'Login & transfer', automation: 'Automation', connection: 'Connection', notifications: 'Notifications', advanced: 'Advanced' } as Record<Tab,string>)[item]}</button>)}
    </div>
    {tab === 'general' && <div className="editor-grid">
      {field('Character name', name, setName, 'My bot')}
      <label className="editor-field"><span>Login type</span><select value={authType} onChange={event => setAuthType(event.target.value as 'offline' | 'microsoft')}><option value="offline">Offline account</option><option value="microsoft">Microsoft account</option></select></label>
      {authType === 'offline' && field('Minecraft username', username, setUsername, 'PlayerName')}
      {field('Server address', host, setHost, 'play.example.net')}
      {field('Port', port, setPort, '25565')}
      {field('Minecraft version', version, setVersion, '1.21.11')}
      {authType === 'microsoft' && <p className="bot-safety-note editor-wide">Microsoft sign-in uses the official device-code flow. Do not enter your Microsoft password here.</p>}
      <label className="editor-field editor-wide"><span>Server password (optional, separate from Microsoft account)</span><input type="password" value={password} onChange={event => { setPassword(event.target.value); setClearPassword(false); }} autoComplete="new-password" placeholder={passwordConfigured ? 'Saved securely — enter a new value to replace' : 'Enter server login password'}/>{passwordConfigured && <button type="button" className="mini-button stop" onClick={() => { setPassword(''); setClearPassword(true); }}>Clear saved password</button>}</label>
      <p className="bot-safety-note editor-wide">{passwordConfigured ? 'A server password is saved in the encrypted local vault.' : 'No server password saved.'} {account ? (passwordEncryptionAvailable ? 'Windows secure storage is available.' : 'Secure storage is unavailable; password saving is disabled.') : 'Secure storage is checked securely when you save a password.'}</p>
    </div>}
    {tab === 'login' && <div className="editor-grid">
      {toggle('Automatic login', settings.login.autoLogin, value => patch('login', { autoLogin: value }))}
      {field('Login command template', settings.login.loginCommand, value => patch('login', { loginCommand: value }))}
      {toggle('Automatic registration', settings.login.autoRegister, value => patch('login', { autoRegister: value }))}
      {field('Register command template', settings.login.registerCommand, value => patch('login', { registerCommand: value }))}
      <p className="bot-safety-note editor-wide">When enabled, matching login/register prompts trigger one server command using the encrypted character password. Verification and CAPTCHA are never automated.</p>
      <label className="editor-field"><span>Server transfer</span><select value={settings.login.transferMode} onChange={event => patch('login', { transferMode: event.target.value as CharacterSettings['login']['transferMode'] })}><option value="none">Disabled</option><option value="command">Command</option><option value="gui">Menu / GUI (not active)</option></select></label>
      {field('Transfer command', settings.login.transferCommand, value => patch('login', { transferCommand: value }), '/skyblock')}
      {field('Second menu target', settings.login.secondMenuTarget, value => patch('login', { secondMenuTarget: value }))}
      {field('Command delay (ms)', settings.login.commandDelayMs, value => patch('login', { commandDelayMs: Number(value) }))}
      {toggle('Slow down login commands', settings.login.slowLogin, value => patch('login', { slowLogin: value }))}
      <label className="editor-field editor-wide"><span>Extra AFK commands (one per line)</span><textarea rows={4} value={settings.login.extraAfkCommands.join('\n')} onChange={event => patch('login', { extraAfkCommands: event.target.value.split('\n').slice(0,20) })}/></label>
    </div>}
    {tab === 'automation' && <div className="editor-grid">
      {toggle('Scheduled AFK commands', settings.automation.antiAfk, value => patch('automation', { antiAfk: value }))}
      {toggle('Movement Anti-AFK (short random movements)', settings.automation.movementAntiAfk, value => patch('automation', { movementAntiAfk: value }))}
      {field('Movement interval (seconds, 15–300)', settings.automation.movementAntiAfkIntervalSeconds, value => patch('automation', { movementAntiAfkIntervalSeconds: Number(value) }))}
      {field('Movement duration (ms, 300–1500)', settings.automation.movementAntiAfkDurationMs, value => patch('automation', { movementAntiAfkDurationMs: Number(value) }))}
      {field('AFK command interval (seconds)', settings.automation.antiAfkIntervalSeconds, value => patch('automation', { antiAfkIntervalSeconds: Number(value) }))}
      {toggle('Automatic eating', settings.automation.autoEat, value => patch('automation', { autoEat: value }))}
      {toggle('Arm-swing clicker (no block breaking / item use)', settings.automation.autoClicker, value => patch('automation', { autoClicker: value }))}
      {toggle('Automatic commands', settings.automation.autoCommands, value => patch('automation', { autoCommands: value }))}
      {toggle('AI chat replies (off by default)', settings.automation.aiChat, value => patch('automation', { aiChat: value }))}
      <p className="bot-safety-note editor-wide">Movement Anti-AFK makes brief random directional movements only while idle; it pauses during exploration, RTP, death and disconnect. AFK commands, auto-eating and arm swings run only while this character is spawned. AFK commands use the commands configured on the Login & transfer tab. AI chat has no API integration and remains inactive.</p>
    </div>}
    {tab === 'connection' && <div className="editor-grid">
      {toggle('Automatic reconnect', settings.connection.autoReconnect, value => patch('connection', { autoReconnect: value }))}
      {toggle('Automatic respawn', settings.connection.autoRespawn, value => patch('connection', { autoRespawn: value }))}
      {field('Reconnect delay (seconds)', settings.connection.reconnectDelaySeconds, value => patch('connection', { reconnectDelaySeconds: Number(value) }))}
      {field('Maximum reconnect attempts', settings.connection.maxReconnectAttempts, value => patch('connection', { maxReconnectAttempts: Number(value) }))}
      {toggle('Low-power mode', settings.connection.lowPowerMode, value => patch('connection', { lowPowerMode: value }))}
      <p className="bot-safety-note editor-wide">Reconnect delay, retry limit and enable/disable are applied independently to this character.</p>
    </div>}
    {tab === 'notifications' && <div className="editor-grid">
      {toggle('Notify after 60 seconds offline', settings.notifications.offlineAfter60Seconds, value => patch('notifications', { offlineAfter60Seconds: value }))}
      {toggle('Notify on low health', settings.notifications.lowHealth, value => patch('notifications', { lowHealth: value }))}
      {field('Low health threshold', settings.notifications.lowHealthThreshold, value => patch('notifications', { lowHealthThreshold: Number(value) }))}
      {toggle('Notify on private message (Java)', settings.notifications.privateMessage, value => patch('notifications', { privateMessage: value }))}
      {toggle('Notify when a player approaches (Java)', settings.notifications.nearbyPlayer, value => patch('notifications', { nearbyPlayer: value }))}
      {toggle('Pause on verification / CAPTCHA', settings.notifications.pauseOnVerification, value => patch('notifications', { pauseOnVerification: value }))}
      {toggle('Stop when a player approaches', settings.notifications.stopWhenPlayerNearby, value => patch('notifications', { stopWhenPlayerNearby: value }))}
      <p className="bot-safety-note editor-wide">Low-health, private-message, nearby-player and 60-second offline alerts are recorded locally. Nearby-player detection uses an 8-block range; enabling the stop option also stops this character's automatic exploration.</p>
    </div>}
    {tab === 'advanced' && <div className="editor-grid">
      {field('Bot group', settings.advanced.group, value => patch('advanced', { group: value }))}
      {field('Notes', settings.advanced.notes, value => patch('advanced', { notes: value }))}
      <p className="bot-safety-note editor-wide">Character settings are stored separately from accounts.json and can be changed without affecting other profiles.</p>
    </div>}
    {error && <div className="error-banner">{error}</div>}
    <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={saving}>Cancel</button><button className="primary-button" disabled={saving || !settingsLoaded}>{saving ? 'Saving…' : !settingsLoaded ? 'Loading…' : 'Save character'}</button></div>
  </form></div>;
}
