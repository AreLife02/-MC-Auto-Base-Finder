import QuickStart from './QuickStart';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import BotManager from './BotManager';
import Discovery from './Discovery';
import { validateAccountInput, parseOfflineUsernames, MAX_OFFLINE_BATCH } from '../lib/validation';

function serverIdentity(host: string, port: number): string {
  return host.trim().toLocaleLowerCase().replace(/\.$/, '') + ':' + port;
}

type Page = 'Dashboard' | 'Accounts' | 'Bot Manager' | 'Discovery' | 'Base Finder' | 'Map' | 'Notifications' | 'History' | 'Settings';
const navigation: { label: Page; icon: string; group: string }[] = [
  { label: 'Dashboard', icon: '◫', group: 'WORKSPACE' },
  { label: 'Accounts', icon: '◎', group: 'WORKSPACE' },
  { label: 'Bot Manager', icon: '◈', group: 'WORKSPACE' },
  { label: 'Discovery', icon: '⌖', group: 'INTELLIGENCE' },
  { label: 'Base Finder', icon: '◇', group: 'INTELLIGENCE' },
  { label: 'Map', icon: '▦', group: 'INTELLIGENCE' },
  { label: 'Notifications', icon: '♧', group: 'SYSTEM' },
  { label: 'History', icon: '◷', group: 'SYSTEM' },
  { label: 'Settings', icon: '⚙', group: 'SYSTEM' }
];

function App() {
  const [page, setPage] = useState<Page>('Dashboard');
  const [accounts, setAccounts] = useState<AccountProfile[]>([]);
  const [appInfo, setAppInfo] = useState<{ version: string; platform: string; packaged: boolean; tokenProtection: string } | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const emptyForm = { authType: 'offline' as 'microsoft' | 'offline', name: '', usernames: '', host: '', port: '25565', version: '1.21.11' };
  const [form, setForm] = useState(emptyForm);

  const refresh = useCallback(async () => {
    if (!window.mcFinder) return;
    setAccounts(await window.mcFinder.listAccounts());
  }, []);
  useEffect(() => {
    refresh().catch(e => setError(String(e)));
    window.mcFinder?.getAppInfo().then(setAppInfo).catch(() => undefined);
    const unsubscribe = window.mcFinder?.onBotEvent(event => {
      if (event.type === 'status') refresh().catch(e => setError(String(e)));
    });
    return () => unsubscribe?.();
  }, [refresh]);

  const onlineCount = useMemo(() => accounts.filter(a => a.status === 'online').length, [accounts]);
  async function addAccount(event: FormEvent) {
    event.preventDefault();
    const server = { host: form.host, port: Number(form.port), version: form.version };
    if (form.authType === 'microsoft') {
      const validationError = validateAccountInput({ name: form.name, ...server, authType: 'microsoft' });
      if (validationError) { setError(validationError); return; }
      setBusy(true); setError('');
      try {
        await window.mcFinder.addAccount({ name: form.name, ...server, authType: 'microsoft' });
        await refresh();
        setForm(emptyForm);
        setShowAdd(false);
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      finally { setBusy(false); }
      return;
    }
    // Offline: one or many player names, one profile per name (no Microsoft involved).
    const names = parseOfflineUsernames(form.usernames);
    if (!names.length) { setError('Enter at least one player name.'); return; }
    if (names.length > MAX_OFFLINE_BATCH) { setError('Add at most ' + MAX_OFFLINE_BATCH + ' player names at once.'); return; }
    for (const username of names) {
      const validationError = validateAccountInput({ name: '', ...server, authType: 'offline', username });
      if (validationError) { setError(username + ': ' + validationError); return; }
    }
    setBusy(true); setError('');
    const failures: string[] = [];
    let added = 0;
    for (const username of names) {
      try { await window.mcFinder.addAccount({ name: names.length === 1 ? form.name : '', ...server, authType: 'offline', username }); added += 1; }
      catch (e) { failures.push(username + ': ' + (e instanceof Error ? e.message : String(e))); }
    }
    await refresh().catch(() => undefined);
    setBusy(false);
    if (failures.length) { setError(added + ' added, ' + failures.length + ' failed. ' + failures.join(' | ')); return; }
    setForm(emptyForm);
    setShowAdd(false);
  }
  async function removeAccount(id: string) {
    if (!window.confirm('Remove this saved account profile?')) return;
    setError('');
    try {
      await window.mcFinder.removeAccount(id);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const grouped = ['WORKSPACE', 'INTELLIGENCE', 'SYSTEM'];
  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">⌖</div><div><strong>MC <span>FINDER</span></strong><small>DESKTOP CONTROL</small></div></div>
      <div className="server-pill"><i /> LOCAL WORKSPACE <span>v0.1</span></div>
      <nav>{grouped.map(group => <div className="nav-group" key={group}><div className="nav-label">{group}</div>{navigation.filter(n => n.group === group).map(item =>
        <button key={item.label} className={page === item.label ? 'nav-item active' : 'nav-item'} onClick={() => setPage(item.label)}><span className="nav-icon">{item.icon}</span>{item.label}{item.label === 'Accounts' && accounts.length > 0 && <em>{accounts.length}</em>}</button>
      )}</div>)}</nav>
      <div className="sidebar-bottom"><div className="avatar">AF</div><div className="profile"><strong>Local operator</strong><small>Personal workspace</small></div><span className="more">···</span></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="crumb">MC FINDER <span>/</span> {page.toUpperCase()}</div><div className="top-actions"><span className="connection"><i /> LOCAL ONLY</span><button className="icon-button" title="Notifications" onClick={() => setPage('Notifications')}>♧</button><div className="top-avatar">A</div></div></header>
      <div className="page-content">
        {page === 'Dashboard' ? <Dashboard accounts={accounts} onlineCount={onlineCount} onAdd={() => { setPage('Accounts'); setShowAdd(true); }} onRefresh={refresh} /> :
        page === 'Accounts' ? <section>
          <div className="page-heading"><div><div className="eyebrow">CONNECTION PROFILES</div><h1>Accounts</h1><p>Manage saved Minecraft server profiles on this device.</p></div><button className="primary-button" onClick={() => setShowAdd(true)}>＋ Add account</button></div>
          {error && <div className="error-banner">{error}</div>}
          <div className="panel"><div className="panel-head"><div><h3>Saved profiles</h3><p>{accounts.length} profile{accounts.length === 1 ? '' : 's'} stored locally</p></div><span className="subtle-tag">LOCAL STORAGE</span></div>
            {accounts.length === 0 ? <div className="empty-state"><div className="empty-icon">◎</div><h3>No accounts yet</h3><p>Add a server profile to prepare your first connection.</p><button className="secondary-button" onClick={() => setShowAdd(true)}>Add first account</button></div> :
              <div className="account-list">{accounts.map(a => <div className="account-row" key={a.id}><div className="account-avatar">{a.name.slice(0,1).toUpperCase()}</div><div className="account-main"><strong>{a.name}</strong><small>{a.host}:{a.port} · Java {a.version}{a.authType === 'offline' ? ' · player ' + a.username : ''}</small></div><span className={'auth-badge ' + a.authType}>{a.authType === 'offline' ? 'OFFLINE' : 'MICROSOFT'}</span><span className={'status ' + a.status}>● {a.status === 'online' ? 'Connected' : a.status === 'connecting' ? 'Connecting' : a.status === 'recovering' ? 'Recovering' : a.status === 'error' ? 'Error' : 'Offline'}</span><button className="text-button danger" onClick={() => removeAccount(a.id)}>Remove</button></div>)}</div>}
          </div>
          <div className="notice"><strong>Multi-session bot management is available.</strong> Offline accounts need only a player name (the server must run in offline mode); Microsoft accounts use device-code sign-in. Open Bot Manager to connect multiple independent profiles and use per-bot chat. Discovery is available for client-loaded blocks where server rules permit it.</div>
        </section> :
        page === 'Bot Manager' ? <BotManager accounts={accounts} onRefresh={refresh} onGoAccounts={() => setPage('Accounts')} /> :
        page === 'Discovery' ? <Discovery accounts={accounts} /> :
        page === 'Base Finder' ? <BaseFinder /> :
        page === 'Map' ? <WorldMap accounts={accounts} /> :
        page === 'Settings' ? <Settings accounts={accounts} onRefresh={refresh} /> :
        page === 'Notifications' || page === 'History' ? <EventLog page={page} /> :
        <ComingSoon page={page} />}
      </div>
      <footer className="statusbar"><span><i /> ALL SYSTEMS IDLE</span><span>{appInfo ? `APP v${appInfo.version} · ${appInfo.platform.toUpperCase()}` : 'DESKTOP PREVIEW'} <b>·</b> MINECRAFT JAVA 1.21.11 TARGET</span>{appInfo ? <span title="How Microsoft sign-in tokens are stored on this computer">TOKENS: {appInfo.tokenProtection === 'encrypted' ? 'ENCRYPTED (WINDOWS DPAPI)' : appInfo.tokenProtection === 'memory-only' ? 'MEMORY ONLY' : 'NOT ENCRYPTED'}</span> : null}</footer>
    </main>
    {showAdd && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setShowAdd(false); }}><form className="modal" onSubmit={addAccount}><div className="modal-head"><div><div className="eyebrow">NEW PROFILE</div><h2>Add account</h2></div><button type="button" className="close-button" onClick={() => setShowAdd(false)}>×</button></div>
      <div className="type-switch" role="tablist"><button type="button" className={form.authType === 'offline' ? 'active' : ''} onClick={() => setForm({ ...form, authType: 'offline' })}>Offline (player name)</button><button type="button" className={form.authType === 'microsoft' ? 'active' : ''} onClick={() => setForm({ ...form, authType: 'microsoft' })}>Microsoft</button></div>
      {form.authType === 'offline' ? <label>Player name(s)<textarea required rows={2} placeholder="Scout_1, Scout_2, Scout_3" value={form.usernames} onChange={e => setForm({ ...form, usernames: e.target.value })} /></label> :
        <label>Profile name<input required maxLength={40} placeholder="My survival account" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>}
      <label>Server address<input required placeholder="play.example.net" value={form.host} onChange={e => setForm({ ...form, host: e.target.value })} /></label>
      <div className="form-grid"><label>Port<input required type="number" min="1" max="65535" value={form.port} onChange={e => setForm({ ...form, port: e.target.value })} /></label><label>Java version<input required value={form.version} onChange={e => setForm({ ...form, version: e.target.value })} /></label></div>
      <p className="form-note">{form.authType === 'offline' ? 'Offline accounts need no Microsoft sign-in or token. Separate several names with commas or new lines to create one profile each. They only work on servers with online-mode=false, and a name must be 3–16 letters, numbers or underscores.' : 'This saves connection details only. No password or Microsoft token is requested or stored here; sign-in happens later with a device code.'}</p>
      {error && <div className="error-banner">{error}</div>}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setShowAdd(false)}>Cancel</button><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div>
    </form></div>}
  </div>;
}


function Settings({ accounts, onRefresh }: { accounts: AccountProfile[]; onRefresh: () => Promise<void> }) {
  const [selectedId, setSelectedId] = useState('');
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookMessage, setWebhookMessage] = useState('');
  const selected = accounts.find(account => account.id === selectedId);

  useEffect(() => {
    if (!selectedId && accounts.length) setSelectedId(accounts[0].id);
    if (selectedId && !accounts.some(account => account.id === selectedId)) setSelectedId(accounts[0]?.id || '');
  }, [accounts, selectedId]);

  useEffect(() => {
    setCommand(accounts.find(account => account.id === selectedId)?.rtpCommand || '');
  }, [accounts, selectedId]);

  useEffect(() => {
    setWebhookUrl('');
    setWebhookMessage('');
    setMessage('');
  }, [selectedId]);

  async function saveWebhook(event: FormEvent) {
    event.preventDefault();
    if (!selectedId) return;
    if (!webhookUrl.trim() && selected?.discordWebhookConfigured && !window.confirm('Remove the saved Discord webhook for this profile?')) return;
    setWebhookBusy(true);
    setWebhookMessage('');
    try {
      const result = await window.mcFinder.setDiscordWebhook(selectedId, webhookUrl);
      await onRefresh();
      setWebhookUrl('');
      setWebhookMessage(result.configured ? 'Discord webhook saved securely on this device.' : 'Discord webhook removed.');
    } catch (error) {
      setWebhookMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setWebhookBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setMessage('');
    try {
      await window.mcFinder.setRtpCommand(selectedId, command);
      await onRefresh();
      setMessage('RTP command saved for this server profile.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <div className="page-heading"><div><div className="eyebrow">APPLICATION CONFIGURATION</div><h1>Settings</h1><p>Configure server-specific behavior without hardcoding commands into the application.</p></div></div>
    <form className="panel" onSubmit={save}>
      <div className="panel-head"><div><h3>Random teleport command</h3><p>Server command used by the continuous RTP discovery loop.</p></div><span className="subtle-tag">PER SERVER</span></div>
      {accounts.length === 0 ? <div className="empty-state"><p>Add a server profile before configuring its RTP command.</p></div> : <>
        <label>Server profile<select value={selectedId} onChange={event => setSelectedId(event.target.value)}>{accounts.map(account => <option key={account.id} value={account.id}>{account.name} — {account.host}:{account.port}</option>)}</select></label>
        <label>RTP command<input maxLength={128} placeholder="/rtp" value={command} onChange={event => setCommand(event.target.value)} /></label>
        <p className="form-note">Enter the exact slash command accepted by this server, for example /rtp or /wild. Leave empty to disable RTP. The loop sends one command at a time, confirms a real position or dimension change, waits for the new area to load, scans it, then repeats every 30 seconds. The loop stops and reports an error if a command times out or the bot disconnects.</p>
        <div className="modal-actions"><button className="primary-button" disabled={busy || !selected}>{busy ? 'Saving…' : 'Save command'}</button></div>
      </>}
      {message && <div className={message.includes('saved') ? 'notice' : 'error-banner'}>{message}</div>}
    </form>
    <form className="panel" onSubmit={saveWebhook}>
      <div className="panel-head"><div><h3>Discord notifications</h3><p>Optional delivery of bot, discovery, and repeated RTP events.</p></div><span className="subtle-tag">{selected?.discordWebhookConfigured ? 'CONFIGURED' : 'NOT CONFIGURED'}</span></div>
      {accounts.length === 0 ? <div className="empty-state"><p>Add a server profile before configuring Discord notifications.</p></div> : <>
        <label>Webhook URL<input type="password" autoComplete="off" maxLength={300} placeholder={selected?.discordWebhookConfigured ? 'Saved securely — enter a new URL to replace' : 'https://discord.com/api/webhooks/...'} value={webhookUrl} onChange={event => setWebhookUrl(event.target.value)} /></label>
        <p className="form-note">Webhook URLs are encrypted with Windows secure storage and are never returned to the renderer or written to event logs. Leave the field empty and save to remove an existing webhook. Discord delivery is optional; in-app history works without it.</p>
        <div className="modal-actions"><button className="primary-button" disabled={webhookBusy || !selected}>{webhookBusy ? 'Saving…' : selected?.discordWebhookConfigured && !webhookUrl ? 'Remove webhook' : 'Save webhook'}</button></div>
      </>}
      {webhookMessage && <div className={webhookMessage.includes('securely') || webhookMessage.includes('removed') ? 'notice' : 'error-banner'}>{webhookMessage}</div>}
    </form>
    <div className="notice"><strong>Safety:</strong> Configure RTP only on servers that explicitly allow bot commands and discovery. Discord delivery is opt-in and uses a securely stored webhook.</div>
  </section>;
}


function WorldMap({ accounts }: { accounts: AccountProfile[] }) {
  const [selectedId, setSelectedId] = useState('');
  const [targets, setTargets] = useState<DiscoveryTarget[]>([]);
  const [regions, setRegions] = useState<DiscoveryRegion[]>([]);
  const [position, setPosition] = useState<{ x: number; y: number; z: number } | null>(null);
  const [dimension, setDimension] = useState('');
  const [goal, setGoal] = useState<{ x: number; y: number; z: number } | null>(null);
  const [route, setRoute] = useState<Array<{ x: number; y: number; z: number }>>([]);
  const [zoom, setZoom] = useState(1);
  const selected = accounts.find(account => account.id === selectedId);

  useEffect(() => {
    if (!selectedId && accounts.length) setSelectedId(accounts[0].id);
    if (selectedId && !accounts.some(account => account.id === selectedId)) setSelectedId(accounts[0]?.id || '');
  }, [accounts, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setPosition(null);
    setDimension('');
    setGoal(null);
    setRoute([]);
    Promise.all([
      window.mcFinder.getTargets(),
      window.mcFinder.getRegions(),
      window.mcFinder.getExplorationState(selectedId)
    ]).then(([nextTargets, nextRegions, snapshot]) => {
      if (!active) return;
      setTargets(nextTargets);
      setRegions(nextRegions);
      setPosition(snapshot.position);
      setDimension(snapshot.dimension || '');
      setGoal(snapshot.goal);
      setRoute(snapshot.route);
    }).catch(() => undefined);
    const unsubscribeBot = window.mcFinder.onBotEvent(event => {
      if (event.accountId !== selectedId) return;
      if ((event.type === 'bot-position' || event.type === 'exploration-position') && event.position) setPosition(event.position);
      if (event.dimension) setDimension(event.dimension);
      if (event.type === 'exploration-position') {
        setRoute(event.route || []);
        setGoal(event.goal || null);
      }
      if (event.type === 'exploration-status' && event.explorationStatus === 'stopped') setRoute([]);
    });
    const unsubscribeApp = window.mcFinder.onAppEvent(event => {
      if (event.type === 'target-found') {
        window.mcFinder.getTargets().then(items => { if (active) setTargets(items); }).catch(() => undefined);
        window.mcFinder.getRegions().then(items => { if (active) setRegions(items); }).catch(() => undefined);
      }
    });
    return () => { active = false; unsubscribeBot(); unsubscribeApp(); };
  }, [selectedId]);

  const server = selected ? serverIdentity(selected.host, selected.port) : '';
  const serverTargets = useMemo(() => targets.filter(target => target.server.toLocaleLowerCase() === server), [targets, server]);
  const activeDimension = dimension || serverTargets[0]?.dimension || '';
  const visibleTargets = serverTargets.filter(target => !activeDimension || target.dimension === activeDimension);
  const visibleRegions = regions.filter(region => region.server.toLocaleLowerCase() === server && (!activeDimension || region.dimension === activeDimension));
  const center = position || (visibleTargets[0] ? { x: visibleTargets[0].x, y: visibleTargets[0].y, z: visibleTargets[0].z } : { x: 0, y: 0, z: 0 });
  const scale = 2 * zoom;
  const px = (x: number) => 300 + (x - center.x) * scale;
  const pz = (z: number) => 170 + (z - center.z) * scale;

  return <section>
    <div className="page-heading"><div><div className="eyebrow">RECORDED WORLD COORDINATES</div><h1>Map</h1><p>Visualize discovered targets and the selected bot's latest known position.</p></div><span className="subtle-tag">{activeDimension ? activeDimension.replace('minecraft:', '').toUpperCase() : 'NO DIMENSION'}</span></div>
    <div className="panel">
      <div className="panel-head"><div><h3>Coordinate map</h3><p>Only recorded, client-observed targets are shown.</p></div><span className="subtle-tag">{visibleTargets.length} TARGETS</span></div>
      <div className="map-heading"><select value={selectedId} onChange={event => setSelectedId(event.target.value)}>{accounts.map(account => <option key={account.id} value={account.id}>{account.name} — {account.host}:{account.port}</option>)}</select><div><button className="mini-button" onClick={() => setZoom(value => Math.max(0.5, value / 1.25))}>−</button><span>{zoom.toFixed(2)}×</span><button className="mini-button" onClick={() => setZoom(value => Math.min(4, value * 1.25))}>+</button></div></div>
      {!selected ? <div className="empty-state"><p>Add a server profile to view its map.</p></div> : <div className="coordinate-map">
        <svg viewBox="0 0 600 340" role="img" aria-label="Coordinate map of discovered targets and bot position">
          {Array.from({ length: 13 }, (_, index) => <g key={index}><line x1={index * 50} y1="0" x2={index * 50} y2="340" /><line x1="0" y1={index * 30} x2="600" y2={index * 30} /></g>)}
          <line className="map-axis" x1="300" y1="0" x2="300" y2="340" /><line className="map-axis" x1="0" y1="170" x2="600" y2="170" />
          {route.length > 1 && <polyline className="map-route" points={route.map(point => px(point.x) + ',' + pz(point.z)).join(' ')} />}
          {visibleRegions.slice(0, 300).map(region => <polygon key={'r-' + region.id} className={'map-region ' + region.level} points={px(region.x)+','+(pz(region.z)-6)+' '+(px(region.x)+6)+','+pz(region.z)+' '+px(region.x)+','+(pz(region.z)+6)+' '+(px(region.x)-6)+','+pz(region.z)} />)}
          {visibleTargets.slice(0, 1000).map(target => <circle key={target.server + ':' + target.dimension + ':' + target.x + ':' + target.y + ':' + target.z} className={'map-target ' + target.type} cx={px(target.x)} cy={pz(target.z)} r="4" />)}
          {goal && <circle className="map-goal" cx={px(goal.x)} cy={pz(goal.z)} r="8" />}
          {position && <g className="map-bot"><circle cx={px(position.x)} cy={pz(position.z)} r="9" /><circle cx={px(position.x)} cy={pz(position.z)} r="3" /></g>}
        </svg>
      </div>}
      <div className="map-legend"><span><i style={{ background: '#f2a56d' }} /> Spawner</span><span><i style={{ background: '#c99be9' }} /> Shulker</span><span><i style={{ background: '#8fb9e8' }} /> Container</span><span><i style={{ background: '#b4e878' }} /> Region</span><span><i style={{ background: '#c6f58e' }} /> Bot</span></div>
      <p className="map-caption">Center: {center.x.toFixed(1)}, {center.z.toFixed(1)} · Bot: {position ? position.x.toFixed(1) + ', ' + position.y.toFixed(1) + ', ' + position.z.toFixed(1) : 'not connected'} · Markers are filtered to one server and dimension.</p>
    </div>
  </section>;
}

function BaseFinder() {
  const [regions, setRegions] = useState<DiscoveryRegion[]>([]);
  const [selectedServer, setSelectedServer] = useState('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = () => window.mcFinder.getRegions().then(items => {
      if (active) setRegions(items);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason));
    });
    load();
    const unsubscribe = window.mcFinder.onAppEvent(event => {
      if (event.type === 'target-found' || event.type === 'discovery-error') load();
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  const servers = useMemo(() => Array.from(new Set(regions.map(region => region.server))).sort(), [regions]);
  const visible = useMemo(() => regions.filter(region =>
    (selectedServer === 'all' || region.server === selectedServer) &&
    (!search || [region.server, region.dimension, region.x, region.y, region.z, ...region.reasons].some(value => String(value).toLocaleLowerCase().includes(search.toLocaleLowerCase())))
  ), [regions, selectedServer, search]);

  return <section>
    <div className="page-heading"><div><div className="eyebrow">HEURISTIC BASE PRIORITIZATION</div><h1>Base Finder</h1><p>Rank areas that deserve review using the targets the connected clients have actually observed.</p></div><span className="subtle-tag">NOT PROOF OF A BASE</span></div>
    <div className="panel">
      <div className="panel-head"><div><h3>Potentially interesting regions</h3><p>Scores are explainable leads, not confirmed player bases.</p></div><span className="subtle-tag">{visible.length} REGIONS</span></div>
      <div className="form-grid"><label>Server<select value={selectedServer} onChange={event => setSelectedServer(event.target.value)}><option value="all">All servers</option>{servers.map(server => <option key={server} value={server}>{server}</option>)}</select></label><label>Search<input placeholder="Coordinates, dimension, reason…" value={search} onChange={event => setSearch(event.target.value)} /></label></div>
      {error && <div className="error-banner">{error}</div>}
      {visible.length === 0 ? <div className="empty-state"><p>There are no matching regions yet. Run Discovery on an allowed server to collect target data.</p></div> :
        <div className="target-table-wrap"><table className="target-table"><thead><tr><th>PRIORITY</th><th>SCORE</th><th>SERVER</th><th>DIMENSION</th><th>COORDINATES</th><th>SPAWNERS</th><th>SHULKERS</th><th>CONTAINERS</th><th>WHY IT SCORED</th></tr></thead><tbody>
          {visible.slice(0, 500).map(region => <tr key={region.id}><td><span className={'target-type ' + region.level}>{region.level.replace('-', ' ')}</span></td><td className="target-coords">{region.score}/100</td><td>{region.server}</td><td>{region.dimension.replace('minecraft:', '')}</td><td className="target-coords">{region.x}, {region.y}, {region.z}</td><td>{region.counts.spawner}</td><td>{region.counts.shulker}</td><td>{region.counts.container}</td><td>{region.reasons.join(' · ')}</td></tr>)}
        </tbody></table></div>}
    </div>
    <div className="notice"><strong>Interpretation:</strong> Spawners and shulker boxes carry more weight than ordinary containers. A high score means inspect the area first; it does not mean a base has been proven.</div>
  </section>;
}

function EventLog({ page }: { page: 'Notifications' | 'History' }) {
  const [events, setEvents] = useState<AppEvent[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    window.mcFinder.getEvents({ limit: 500 }).then(items => {
      if (active) setEvents(items);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason));
    });
    const unsubscribe = window.mcFinder.onAppEvent(event => {
      setEvents(current => [event, ...current.filter(item => item.id !== event.id)].slice(0, 500));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const heading = page === 'Notifications' ? 'Notifications' : 'Activity history';
  return <section>
    <div className="page-heading"><div><div className="eyebrow">LOCAL EVENT FEED</div><h1>{heading}</h1><p>Persistent events from bot connections, discoveries, and RTP operations on this device.</p></div><span className="subtle-tag">{events.length} EVENTS</span></div>
    <div className="panel">
      <div className="panel-head"><div><h3>{page === 'Notifications' ? 'Recent notifications' : 'Recent activity'}</h3><p>Newest events appear first. Sensitive-looking values are redacted before storage.</p></div><span className="subtle-tag">LOCAL ONLY</span></div>
      {error && <div className="error-banner">{error}</div>}
      {events.length === 0 ? <div className="empty-state"><div className="empty-icon">◷</div><h3>No events recorded</h3><p>Bot connection and discovery activity will appear here.</p></div> :
        <div className="activity-empty">{events.map(event => <div className="activity-line" key={event.id}>
          <span className={'activity-dot ' + (event.level === 'success' ? 'green' : event.level === 'error' ? 'red' : event.level === 'warning' ? 'amber' : 'blue')} />
          <div><strong>{event.title}</strong><small>{event.detail || event.type}{event.accountId ? ' · Profile ' + event.accountId.slice(0, 8) : ''}</small></div>
          <time>{new Date(event.at).toLocaleString()}</time>
        </div>)}</div>}
    </div>
  </section>;
}

function Dashboard({ accounts, onlineCount, onAdd, onRefresh }: { accounts: AccountProfile[]; onlineCount: number; onAdd: () => void; onRefresh: () => Promise<void> }) {
  const [targetCount, setTargetCount] = useState(0);
  const [regionCount, setRegionCount] = useState(0);
  const [recentEvents, setRecentEvents] = useState<AppEvent[]>([]);
  useEffect(() => {
    let active = true;
    Promise.all([window.mcFinder.getTargets(), window.mcFinder.getRegions(), window.mcFinder.getEvents({ limit: 5 })]).then(([targets, regions, events]) => {
      if (!active) return;
      setTargetCount(targets.length);
      setRegionCount(regions.length);
      setRecentEvents(events);
    }).catch(() => undefined);
    const unsubscribe = window.mcFinder.onAppEvent(event => {
      setRecentEvents(current => [event, ...current.filter(item => item.id !== event.id)].slice(0, 5));
      if (event.type === 'target-found') {
        window.mcFinder.getTargets().then(items => setTargetCount(items.length)).catch(() => undefined);
        window.mcFinder.getRegions().then(items => setRegionCount(items.length)).catch(() => undefined);
      }
    });
    return () => { active = false; unsubscribe(); };
  }, []);
  return <section>
    <QuickStart accounts={accounts} onAdd={onAdd} onRefresh={onRefresh} />
    <div className="welcome-row"><div><div className="eyebrow">OVERVIEW / {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase()}</div><h1>Command center</h1><p>Your Minecraft discovery workspace at a glance.</p></div><button className="primary-button" onClick={onAdd}>＋ Add account</button></div>
    <div className="hero-panel"><div className="hero-copy"><div className="live-label"><i /> PROJECT INITIALIZED</div><h2>Find what matters.<br/><span>Know where to look.</span></h2><p>A lightweight local control center for your Minecraft accounts and permitted world discovery.</p><button className="hero-button" onClick={onAdd}>Set up your first account <span>→</span></button></div><div className="hero-art"><div className="radar radar-one" /><div className="radar radar-two" /><div className="radar-core">⌖</div><span className="radar-dot dot-a" /><span className="radar-dot dot-b" /><span className="radar-dot dot-c" /><div className="radar-caption">SCANNING MODULE <b>STANDBY</b></div></div><div className="hero-grid" /></div>
    <div className="stats-grid">
      <Stat label="SAVED ACCOUNTS" value={accounts.length.toString().padStart(2, '0')} detail="Local profiles" icon="◎" />
      <Stat label="ACTIVE BOTS" value={onlineCount.toString().padStart(2, '0')} detail="Connected bot sessions" icon="◈" />
      <Stat label="DISCOVERED TARGETS" value={targetCount.toString().padStart(2, '0')} detail="Recorded target coordinates" icon="◇" />
      <Stat label="POTENTIAL REGIONS" value={regionCount.toString().padStart(2, '0')} detail="Heuristic leads, not confirmed bases" icon="▦" />
    </div>
    <div className="dashboard-grid"><div className="panel"><div className="panel-head"><div><h3>Workspace activity</h3><p>Latest local project events</p></div><span className="subtle-tag">LIVE FEED</span></div><div className="activity-empty">{recentEvents.length ? recentEvents.map(event => <div className="activity-line" key={event.id}><span className={'activity-dot ' + (event.level === 'success' ? 'green' : event.level === 'error' ? 'red' : event.level === 'warning' ? 'amber' : 'blue')} /><div><strong>{event.title}</strong><small>{event.detail || event.type}</small></div><time>{new Date(event.at).toLocaleTimeString()}</time></div>) : <div className="empty-state"><p>No recorded activity yet. Bot and discovery events will appear here.</p></div>}</div></div>
      <div className="panel system-panel"><div className="panel-head"><div><h3>System overview</h3><p>Local runtime status</p></div><span className="subtle-tag">DEVICE</span></div><div className="system-row"><span>Desktop shell</span><b className="good">READY</b></div><div className="system-row"><span>Account storage</span><b className="good">READY</b></div><div className="system-row"><span>Minecraft connection</span><b className="pending">PENDING</b></div><div className="system-row"><span>Discovery scanner</span><b className="pending">PENDING</b></div></div></div>
  </section>;
}
function Stat({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><i>{icon}</i></div><strong>{value}</strong><small>{detail}</small></div>;
}
function ComingSoon({ page }: { page: Page }) {
  const descriptions: Record<Page, string> = {
    Dashboard: '', Accounts: '', 'Bot Manager': 'Connection lifecycle, chat, and independent controls for multiple bot sessions.',
    Discovery: 'Inspect client-loaded blocks for spawners and storage targets, only where server rules permit it.',
    'Base Finder': 'A searchable, de-duplicated registry of discovered spawners, chests, shulkers, and custom targets.',
    Map: 'A world view for verified positions and loaded client-side data. No hidden or unloaded chunks.',
    Notifications: 'In-app alerts and optional Discord webhook delivery for newly recorded targets.',
    History: 'A durable timeline of bot sessions, discoveries, reconnects, and errors.',
    Settings: 'Application preferences, performance limits, privacy, and server-rule safeguards.'
  };
  return <section><div className="page-heading"><div><div className="eyebrow">PROJECT MODULE</div><h1>{page}</h1><p>{descriptions[page]}</p></div></div><div className="panel coming-panel"><div className="coming-symbol">⌁</div><span className="subtle-tag">NOT IMPLEMENTED</span><h2>{page} module is in the roadmap</h2><p>This section is intentionally marked as pending. It will be enabled only when its underlying feature is implemented and tested.</p></div></section>;
}

export default App;
