import { useEffect, useMemo, useState } from 'react';

interface Props {
  accounts: AccountProfile[];
}

export default function Discovery({ accounts }: Props) {
  const [selectedId, setSelectedId] = useState('');
  const [targets, setTargets] = useState<DiscoveryTarget[]>([]);
  const [status, setStatus] = useState<'scanning' | 'stopped' | 'error'>('stopped');
  const [detail, setDetail] = useState('Connect a bot before starting discovery.');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [regions, setRegions] = useState<DiscoveryRegion[]>([]);

  useEffect(() => {
    window.mcFinder.getTargets().then(setTargets).catch(error => setDetail(String(error)));
    window.mcFinder.getRegions().then(setRegions).catch(error => setDetail(String(error)));
  }, []);

  useEffect(() => {
    if (!selectedId && accounts.length) setSelectedId(accounts[0].id);
    if (selectedId && !accounts.some(account => account.id === selectedId)) setSelectedId(accounts[0]?.id || '');
  }, [accounts, selectedId]);

  useEffect(() => window.mcFinder.onBotEvent(event => {
    if (event.accountId !== selectedId) return;
    if (event.type === 'discovery-targets' && event.targets?.length) {
      setTargets(current => {
        const byKey = new Map(current.map(target => [
          [target.server, target.dimension, target.x, target.y, target.z].join(':'),
          target
        ]));
        for (const target of event.targets!) {
          const key = [target.server, target.dimension, target.x, target.y, target.z].join(':');
          const previous = byKey.get(key);
          byKey.set(key, previous ? { ...previous, ...target, firstSeen: previous.firstSeen } : target);
        }
        return Array.from(byKey.values())
          .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))
          .slice(0, 10000);
      });
    }
    if (event.type === 'discovery-targets') window.mcFinder.getRegions().then(setRegions).catch(() => {});
    if (event.type === 'discovery-status' && event.discoveryStatus) {
      setStatus(event.discoveryStatus);
      setDetail(event.detail || '');
    }
  }), [selectedId]);

  const selected = accounts.find(account => account.id === selectedId);
  const visibleTargets = useMemo(() => targets
    .filter(target => !selected || target.accountId === selected.id)
    .filter(target => filter === 'all' || target.type === filter)
    .filter(target => !search || [target.block, target.server, target.dimension, target.type, target.x, target.y, target.z].some(value => String(value).toLocaleLowerCase().includes(search.toLocaleLowerCase())))
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)), [targets, selected, filter, search]);

  async function start() {
    if (!selectedId || !selected || selected.status !== 'online') return;
    if (!window.confirm('Only scan this server if its rules explicitly allow bot clients and block discovery. The scanner will inspect only blocks already loaded by this client; it will not move or request chunks. Continue?')) return;
    setBusy(true);
    try {
      await window.mcFinder.startDiscovery(selectedId);
      setStatus('scanning');
      setDetail('Discovery started. Inspecting client-loaded blocks.');
    } catch (error) {
      setStatus('error');
      setDetail(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (!selectedId) return;
    setBusy(true);
    try { await window.mcFinder.stopDiscovery(selectedId); }
    catch (error) { setDetail(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }

  return <section>
    <div className="page-heading"><div><div className="eyebrow">CLIENT-SIDE WORLD INSPECTION</div><h1>Discovery</h1><p>Find spawners and storage blocks in chunks already loaded by your connected client.</p></div><span className="subtle-tag">NO MOVEMENT · NO CHUNK REQUESTS</span></div>
    <div className="panel discovery-control">
      <div className="discovery-select"><label htmlFor="discovery-account">Connected bot</label><select id="discovery-account" value={selectedId} onChange={event => setSelectedId(event.target.value)}>
        {accounts.length === 0 && <option value="">No saved profiles</option>}
        {accounts.map(account => <option key={account.id} value={account.id}>{account.name} — {account.host}:{account.port}</option>)}
      </select></div>
      <div className="discovery-state"><span className={'state-dot ' + status} /><div><strong>{status === 'scanning' ? 'Scanning loaded area' : status === 'error' ? 'Discovery error' : 'Discovery stopped'}</strong><small>{detail}</small></div></div>
      {status === 'scanning' ? <button className="secondary-button" disabled={busy} onClick={stop}>{busy ? 'Please wait…' : 'Stop discovery'}</button> :
        <button className="primary-button" disabled={!selected || selected.status !== 'online' || busy} onClick={start}>{busy ? 'Starting…' : 'Start discovery'}</button>}
    </div>
    <div className="panel discovery-results">
      <div className="panel-head"><div><h3>Discovered targets</h3><p>{visibleTargets.length} shown · saved locally on this PC</p></div><input className="discovery-search" type="search" placeholder="Search block, coordinates, server…" value={search} onChange={event => setSearch(event.target.value)} /><select className="discovery-filter" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All types</option><option value="spawner">Spawners</option><option value="container">Chests & barrels</option><option value="shulker">Shulker boxes</option></select></div>
      {visibleTargets.length === 0 ? <div className="empty-state"><div className="empty-icon">⌖</div><h3>No targets recorded</h3><p>Connect an allowed bot, then start discovery. Only currently client-loaded blocks are inspected.</p></div> :
        <div className="target-table-wrap"><table className="target-table"><thead><tr><th>TYPE</th><th>BLOCK</th><th>COORDINATES</th><th>DIMENSION</th><th>LAST SEEN</th></tr></thead><tbody>
          {visibleTargets.map(target => <tr key={[target.server, target.dimension, target.x, target.y, target.z].join(':')}><td><span className={'target-type ' + target.type}>{target.type}</span></td><td>{target.block.replaceAll('_', ' ')}</td><td className="target-coords">{target.x}, {target.y}, {target.z}</td><td>{target.dimension.replace('minecraft:', '')}</td><td>{new Date(target.lastSeen).toLocaleString()}</td></tr>)}
        </tbody></table></div>}
    </div>
    <div className="panel discovery-results">
      <div className="panel-head"><div><h3>Potentially interesting regions</h3><p>Heuristic score from nearby discovered targets; not proof of a player base</p></div><span className="subtle-tag">{regions.length} regions</span></div>
      {regions.length === 0 ? <div className="empty-state"><p>Region analysis will appear after targets are discovered.</p></div> :
        <div className="target-table-wrap"><table className="target-table"><thead><tr><th>INTEREST</th><th>SCORE</th><th>COORDINATES</th><th>SPAWNERS</th><th>SHULKERS</th><th>CONTAINERS</th></tr></thead><tbody>
          {regions.slice(0, 100).map(region => <tr key={region.id}><td><span className={'target-type ' + region.level}>{region.level.replace('-', ' ')}</span></td><td className="target-coords">{region.score}/100</td><td className="target-coords">{region.x}, {region.y}, {region.z}</td><td>{region.counts.spawner}</td><td>{region.counts.shulker}</td><td>{region.counts.container}</td></tr>)}
        </tbody></table></div>}
    </div>
    <div className="notice"><strong>Important:</strong> This first scanner does not locate complete bases. It records known spawners, chests, barrels, and shulker boxes within 48 blocks of the bot, using only the client's loaded world data. Use it only where server rules permit discovery.</div>
  </section>;
}
