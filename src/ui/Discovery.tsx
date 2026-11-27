import { useEffect, useMemo, useState } from 'react';

function serverIdentity(host: string, port: number): string {
  return host.trim().toLocaleLowerCase().replace(/\.$/, '') + ':' + port;
}

interface Props {
  accounts: AccountProfile[];
}

export default function Discovery({ accounts }: Props) {
  const [selectedId, setSelectedId] = useState('');
  const [targets, setTargets] = useState<DiscoveryTarget[]>([]);
  const [status, setStatus] = useState<'scanning' | 'stopped' | 'error'>('stopped');
  const [detail, setDetail] = useState('Connect a bot before starting discovery.');
  const [busy, setBusy] = useState(false);
  const [rtpStatus, setRtpStatus] = useState<'idle' | 'waiting' | 'running' | 'success' | 'error'>('idle');
  const [rtpDetail, setRtpDetail] = useState('Configure a server command in Settings to use RTP.');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [regions, setRegions] = useState<DiscoveryRegion[]>([]);
  const [explorationStatus, setExplorationStatus] = useState<'stopped' | 'moving' | 'recovering'>('stopped');
  const [explorationDetail, setExplorationDetail] = useState('Exploration is stopped.');
  const [botPosition, setBotPosition] = useState<{ x: number; y: number; z: number } | null>(null);
  const [explorationGoal, setExplorationGoal] = useState<{ x: number; y: number; z: number } | null>(null);
  const [visitedCells, setVisitedCells] = useState(0);
  const [botDimension, setBotDimension] = useState('');
  const [routePoints, setRoutePoints] = useState<Array<{ x: number; y: number; z: number }>>([]);
  const [mapZoom, setMapZoom] = useState(1);
  const [targetPage, setTargetPage] = useState(0);

  useEffect(() => {
    let active = true;
    window.mcFinder.getTargets().then(items => { if (active) setTargets(items); }).catch(error => { if (active) setDetail(String(error)); });
    window.mcFinder.getRegions().then(items => { if (active) setRegions(items); }).catch(error => { if (active) setDetail(String(error)); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedId && accounts.length) setSelectedId(accounts[0].id);
    if (selectedId && !accounts.some(account => account.id === selectedId)) setSelectedId(accounts[0]?.id || '');
  }, [accounts, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setBotPosition(null);
    setBotDimension('');
    setRtpStatus('idle');
    setRtpDetail('Configure a server command in Settings to use RTP.');
    window.mcFinder.getRtpState(selectedId).then(state => {
      if (!active) return;
      setRtpStatus(state.status);
      setRtpDetail(state.active ? 'Continuous RTP discovery is active.' : 'Configure a server command in Settings to use RTP.');
    }).catch(() => undefined);
    setExplorationGoal(null);
    setRoutePoints([]);
    setVisitedCells(0);
    setExplorationStatus('stopped');
    setExplorationDetail('Loading exploration status…');
    window.mcFinder.getExplorationState(selectedId).then(snapshot => {
      if (!active) return;
      setExplorationStatus(snapshot.explorationStatus);
      setExplorationDetail(snapshot.detail);
      setBotPosition(snapshot.position);
      setExplorationGoal(snapshot.goal);
      setVisitedCells(snapshot.visitedCells);
      setRoutePoints(snapshot.route);
      setBotDimension(snapshot.dimension || '');
    }).catch(error => {
      if (active) setExplorationDetail(error instanceof Error ? error.message : String(error));
    });
    return () => { active = false; };
  }, [selectedId]);

  useEffect(() => window.mcFinder.onBotEvent(event => {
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
    if (event.type === 'discovery-targets' && (event.newCount || 0) > 0) {
      window.mcFinder.getRegions().then(setRegions).catch(() => {});
    }
    if (event.accountId !== selectedId) return;
    if (event.type === 'exploration-status' && event.explorationStatus) {
      setExplorationStatus(event.explorationStatus === 'stopped' ? 'stopped' : event.explorationStatus);
      setExplorationDetail(event.detail || '');
      if (event.explorationStatus === 'stopped') setRoutePoints([]);
      if (event.goal) setExplorationGoal(event.goal);
    }
    if (event.type === 'bot-position' && event.position) {
      setBotPosition(event.position);
      if (event.dimension) setBotDimension(event.dimension);
    }
    if (event.type === 'exploration-position' && event.position) {
      setBotPosition(event.position);
      if (event.route) setRoutePoints(event.route);
      if (event.goal) setExplorationGoal(event.goal);
      if (typeof event.visitedCells === 'number') setVisitedCells(event.visitedCells);
      if (event.dimension) setBotDimension(event.dimension);
    }
    if (event.type === 'rtp-status' && event.rtpStatus) {
      setRtpStatus(event.rtpStatus);
      setRtpDetail(event.detail || '');
    }
    if (event.type === 'discovery-status' && event.discoveryStatus) {
      setStatus(event.discoveryStatus);
      setDetail(event.detail || '');
    }
  }), [selectedId]);

  const selected = accounts.find(account => account.id === selectedId);
  const visibleTargets = useMemo(() => targets
    .filter(target => !selected || target.server.toLocaleLowerCase() === serverIdentity(selected.host, selected.port))
    .filter(target => !botDimension || target.dimension === botDimension)
    .filter(target => filter === 'all' || target.type === filter)
    .filter(target => !search || [target.block, target.server, target.dimension, target.type, target.x, target.y, target.z].some(value => String(value).toLocaleLowerCase().includes(search.toLocaleLowerCase())))
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)), [targets, selected, filter, search, botDimension]);
  useEffect(() => { setTargetPage(0); }, [selectedId, filter, search, botDimension]);
  const targetPageSize = 100;
  const targetPageCount = Math.max(1, Math.ceil(visibleTargets.length / targetPageSize));
  const safeTargetPage = Math.min(targetPage, targetPageCount - 1);
  const pageTargets = visibleTargets.slice(safeTargetPage * targetPageSize, (safeTargetPage + 1) * targetPageSize);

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

  async function startRtpDiscovery() {
    if (!selectedId || !selected || selected.status !== 'online' || !selected.rtpCommand) return;
    if (!window.confirm('Start continuous RTP discovery: send the configured command, confirm each teleport, wait for the loaded area, scan it, then repeat every 30 seconds? Use only where this server permits bots, commands, and discovery.')) return;
    setBusy(true);
    setRtpStatus('waiting');
    setRtpDetail('Waiting for the server to confirm the teleport.');
    try {
      await window.mcFinder.startRtpDiscovery(selectedId);
      setRtpStatus('running');
      setRtpDetail('First teleport confirmed. Discovery is continuing; another RTP is scheduled every 30 seconds.');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setRtpStatus(message.toLowerCase().includes('cancelled') ? 'idle' : 'error');
      setRtpDetail(message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelRtp() {
    if (!selectedId) return;
    await window.mcFinder.cancelRtp(selectedId);
    setRtpStatus('idle');
    setRtpDetail('RTP request cancelled.');
  }

  async function startExploration() {
    if (!selectedId || !selected || selected.status !== 'online') return;
    if (!window.confirm('The bot will scan nearby blocks and walk up to 128 blocks from its starting point. It only plans routes through already loaded, walkable blocks and stops when no safe route is available. This also starts automatic target discovery if it is not already running. Use only on servers where bot clients, movement, and block discovery are permitted. Start?')) return;
    setBusy(true);
    try {
      const result = await window.mcFinder.startExploration(selectedId, { radius: 8, maxDistance: 128 });
      if (result.started) {
        setExplorationStatus('moving');
        setExplorationDetail('Planning a safe route through loaded terrain.');
      } else {
        setExplorationStatus('stopped');
      }
    } catch (error) {
      setExplorationStatus('stopped');
      setExplorationDetail(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  }

  async function stopExploration() {
    if (!selectedId) return;
    setBusy(true);
    try { await window.mcFinder.stopExploration(selectedId); }
    catch (error) { setExplorationDetail(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }

  async function stop() {
    if (!selectedId) return;
    setBusy(true);
    try { await window.mcFinder.stopDiscovery(selectedId); }
    catch (error) { setDetail(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }

  const visibleRegions = regions.filter(region => selected && region.server.toLocaleLowerCase() === serverIdentity(selected.host, selected.port) && (!botDimension || region.dimension === botDimension));
  const mapCenter = botPosition || (visibleTargets[0] ? { x: visibleTargets[0].x, z: visibleTargets[0].z } : { x: 0, z: 0 });
  const mapScale = 2.1 * mapZoom;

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
      <button className="secondary-button" disabled={rtpStatus === 'waiting' || rtpStatus === 'running' ? false : (!selected || selected.status !== 'online' || !selected.rtpCommand || busy)} onClick={rtpStatus === 'waiting' || rtpStatus === 'running' ? cancelRtp : startRtpDiscovery}>{rtpStatus === 'waiting' || rtpStatus === 'running' ? 'Stop RTP loop' : 'Start RTP loop'}</button>
      <div className={'notice ' + (rtpStatus === 'error' ? 'error-banner' : '')}><strong>RTP:</strong> {rtpDetail}</div>
    </div>
    <div className="panel exploration-panel">
      <div className="panel-head"><div><h3>Automatic exploration</h3><p>Automatic target scanning plus bounded walking, collision checks, and stuck recovery</p></div><span className={'target-type ' + (explorationStatus === 'moving' ? 'spawner' : 'container')}>{explorationStatus}</span></div>
      <div className="exploration-toolbar">
        <div className="exploration-detail"><strong>{explorationStatus === 'moving' ? 'Bot is exploring' : explorationStatus === 'recovering' ? 'Recovering movement' : 'Exploration stopped'}</strong><small>{explorationDetail}</small></div>
        {explorationStatus === 'stopped' ? <button className="primary-button" disabled={!selected || selected.status !== 'online' || busy} onClick={startExploration}>{busy ? 'Please wait…' : 'Start automatic exploration'}</button> : <button className="secondary-button" disabled={busy} onClick={stopExploration}>{busy ? 'Please wait…' : 'Stop movement'}</button>}
      </div>
      <div className="exploration-metrics"><span>BOT POSITION <b>{botPosition ? `${botPosition.x.toFixed(1)}, ${botPosition.y.toFixed(1)}, ${botPosition.z.toFixed(1)}` : 'Waiting for position'}</b></span><span>NEXT WAYPOINT <b>{explorationGoal ? `${explorationGoal.x}, ${explorationGoal.y}, ${explorationGoal.z}` : '—'}</b></span><span>VISITED CELLS <b>{visitedCells}</b></span></div>
      <div className="map-heading"><strong>Coordinate map</strong><div><button className="mini-button" onClick={() => setMapZoom(value => Math.max(0.5, value / 1.25))}>−</button><span>{mapZoom.toFixed(2)}×</span><button className="mini-button" onClick={() => setMapZoom(value => Math.min(4, value * 1.25))}>+</button></div></div>
      <div className="coordinate-map">
        <svg viewBox="0 0 600 340" role="img" aria-label="Coordinate map of recorded targets relative to the bot">
          {Array.from({ length: 13 }, (_, index) => <g key={index}><line x1={index * 50} y1="0" x2={index * 50} y2="340" /><line x1="0" y1={index * 30} x2="600" y2={index * 30} /></g>)}
          <line className="map-axis" x1="300" y1="0" x2="300" y2="340" /><line className="map-axis" x1="0" y1="170" x2="600" y2="170" />
          {routePoints.length > 1 && <polyline className="map-route" points={routePoints.map(point => `${300 + (point.x - mapCenter.x) * mapScale},${170 + (point.z - mapCenter.z) * mapScale}`).join(' ')} />}
          {visibleRegions.slice(0, 300).map(region => <polygon key={'r-' + region.id} className={'map-region ' + region.level} points={`${300 + (region.x - mapCenter.x) * mapScale},${170 + (region.z - mapCenter.z) * mapScale - 6} ${300 + (region.x - mapCenter.x) * mapScale + 6},${170 + (region.z - mapCenter.z) * mapScale} ${300 + (region.x - mapCenter.x) * mapScale},${170 + (region.z - mapCenter.z) * mapScale + 6} ${300 + (region.x - mapCenter.x) * mapScale - 6},${170 + (region.z - mapCenter.z) * mapScale}`}><title>{region.level} interest · {region.score}/100 · {region.x}, {region.y}, {region.z}</title></polygon>)}
          {visibleTargets.slice(0, 500).map(target => <circle key={'t-' + target.server + target.dimension + target.x + ',' + target.y + ',' + target.z} className={'map-target ' + target.type} cx={300 + (target.x - mapCenter.x) * mapScale} cy={170 + (target.z - mapCenter.z) * mapScale} r={target.type === 'spawner' ? 4.5 : 3}><title>{target.type}: {target.block} · {target.x}, {target.y}, {target.z}</title></circle>)}
          {botPosition && <g className="map-bot"><circle cx="300" cy="170" r="9" /><circle cx="300" cy="170" r="3" /></g>}
          {explorationGoal && <circle className="map-goal" cx={300 + (explorationGoal.x - mapCenter.x) * mapScale} cy={170 + (explorationGoal.z - mapCenter.z) * mapScale} r="7"><title>Next waypoint: {explorationGoal.x}, {explorationGoal.y}, {explorationGoal.z}</title></circle>}
        </svg>
      </div>
      <div className="map-legend"><span><i className="legend-bot" />Bot</span><span><i className="legend-spawner" />Spawner</span><span><i className="legend-container" />Container</span><span><i className="legend-shulker" />Shulker</span><span><i className="legend-region" />Interesting region</span></div>
      <p className="map-caption">Map uses real X/Z coordinates relative to the current bot position. It displays recorded targets only; unexplored terrain and unloaded chunks are not represented.</p>
    </div>
    <div className="panel discovery-results">
      <div className="panel-head"><div><h3>Discovered targets</h3><p>{visibleTargets.length} shown · saved locally on this PC</p></div><input className="discovery-search" type="search" placeholder="Search block, coordinates, server…" value={search} onChange={event => setSearch(event.target.value)} /><select className="discovery-filter" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All types</option><option value="spawner">Spawners</option><option value="container">Chests & barrels</option><option value="shulker">Shulker boxes</option></select></div>
      {visibleTargets.length === 0 ? <div className="empty-state"><div className="empty-icon">⌖</div><h3>No targets recorded</h3><p>Connect an allowed bot, then start discovery. Only currently client-loaded blocks are inspected.</p></div> :
        <div className="target-table-wrap"><table className="target-table"><thead><tr><th>TYPE</th><th>BLOCK</th><th>COORDINATES</th><th>DIMENSION</th><th>LAST SEEN</th></tr></thead><tbody>
          {pageTargets.map(target => <tr key={[target.server, target.dimension, target.x, target.y, target.z].join(':')}><td><span className={'target-type ' + target.type}>{target.type}</span></td><td>{target.block.replaceAll('_', ' ')}</td><td className="target-coords">{target.x}, {target.y}, {target.z}</td><td>{target.dimension.replace('minecraft:', '')}</td><td>{new Date(target.lastSeen).toLocaleString()}</td></tr>)}
        </tbody></table></div>}
      {visibleTargets.length > 0 && <div className="target-pagination">
        <span>Showing {safeTargetPage * targetPageSize + 1}–{Math.min((safeTargetPage + 1) * targetPageSize, visibleTargets.length)} of {visibleTargets.length}</span>
        <div><button className="mini-button" disabled={safeTargetPage === 0} onClick={() => setTargetPage(page => Math.max(0, page - 1))}>Previous</button><span>Page {safeTargetPage + 1} / {targetPageCount}</span><button className="mini-button" disabled={safeTargetPage >= targetPageCount - 1} onClick={() => setTargetPage(page => Math.min(targetPageCount - 1, page + 1))}>Next</button></div>
      </div>}
    </div>
    <div className="panel discovery-results">
      <div className="panel-head"><div><h3>Potentially interesting regions</h3><p>Heuristic score from nearby discovered targets; not proof of a player base</p></div><span className="subtle-tag">{visibleRegions.length} regions</span></div>
      {visibleRegions.length === 0 ? <div className="empty-state"><p>Region analysis will appear after targets are discovered.</p></div> :
        <div className="target-table-wrap"><table className="target-table"><thead><tr><th>INTEREST</th><th>SCORE</th><th>SERVER</th><th>DIMENSION</th><th>COORDINATES</th><th>SPAWNERS</th><th>SHULKERS</th><th>CONTAINERS</th><th>SCORE REASONS</th></tr></thead><tbody>
          {visibleRegions.slice(0, 100).map(region => <tr key={region.id}><td><span className={'target-type ' + region.level}>{region.level.replace('-', ' ')}</span></td><td className="target-coords">{region.score}/100</td><td>{region.server}</td><td>{region.dimension.replace('minecraft:', '')}</td><td className="target-coords">{region.x}, {region.y}, {region.z}</td><td>{region.counts.spawner}</td><td>{region.counts.shulker}</td><td>{region.counts.container}</td><td>{region.reasons.join(' · ')}</td></tr>)}
        </tbody></table></div>}
    </div>
    <div className="notice"><strong>Important:</strong> This first scanner does not locate complete bases. It records known spawners, chests, barrels, and shulker boxes within 48 blocks of the bot, using only the client's loaded world data. Use it only where server rules permit discovery.</div>
  </section>;
}
