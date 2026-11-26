import { useEffect, useRef, useState, type FormEvent } from 'react';

interface Props {
  accounts: AccountProfile[];
  onRefresh: () => Promise<void>;
  onGoAccounts: () => void;
}

export default function BotManager({ accounts, onRefresh, onGoAccounts }: Props) {
  const [selectedId, setSelectedId] = useState('');
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState('');
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [authCode, setAuthCode] = useState<{ code: string; uri: string; expiresIn?: number; accountName?: string } | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState('');
  const cancelBatch = useRef(false);

  useEffect(() => {
    if (!selectedId && accounts.length) setSelectedId(accounts[0].id);
    if (selectedId && !accounts.some(account => account.id === selectedId)) setSelectedId(accounts[0]?.id || '');
  }, [accounts, selectedId]);

  useEffect(() => {
    if (!selectedId) { setMessages([]); setAuthCode(null); return; }
    let active = true;
    setAuthCode(null);
    window.mcFinder.getChatHistory(selectedId).then(items => { if (active) setMessages(items); }).catch(e => { if (active) setError(String(e)); });
    const unsubscribe = window.mcFinder.onBotEvent(event => {
      if (event.type === 'auth-code' && event.userCode) {
        const accountName = accounts.find(account => account.id === event.accountId)?.name || 'Minecraft account';
        setAuthCode({ code: event.userCode, uri: event.verificationUri || 'https://www.microsoft.com/link', expiresIn: event.expiresIn, accountName });
      }
      if (event.accountId !== selectedId) return;
      if (event.type === 'chat' && event.message) {
        setMessages(current => [...current, {
          direction: event.direction || 'incoming',
          message: event.message || '',
          at: event.at
        }].slice(-200));
      }
      if (event.type === 'status' && event.status === 'error') setError(event.detail || 'Connection error');
    });
    return () => { active = false; unsubscribe(); };
  }, [selectedId, onRefresh]);

  const selected = accounts.find(account => account.id === selectedId);
  const activeBotCount = accounts.filter(account => ['online', 'connecting', 'recovering'].includes(account.status)).length;
  const botSlotsRemaining = Math.max(0, 30 - activeBotCount);
  async function start(accountId: string) {
    if (!window.confirm('Only continue if this Minecraft server allows automated clients and alternate accounts. The bot will use Microsoft device-code sign-in. Continue?')) return;
    setBusyId(accountId); setError(''); setAuthCode(null);
    try { await window.mcFinder.startBot(accountId); await onRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusyId(''); }
  }
  function waitForOnline(accountId: string, timeoutMs = 120000): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timeout: ReturnType<typeof setTimeout>;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        unsubscribe();
        error ? reject(error) : resolve();
      };
      const unsubscribe = window.mcFinder.onBotEvent(event => {
        if (event.accountId !== accountId || event.type !== 'status') return;
        if (event.status === 'online') finish();
        else if (event.status === 'error' || event.status === 'offline') finish(new Error(event.detail || 'Bot did not reach the online state.'));
      });
      timeout = setTimeout(() => finish(new Error('Timed out waiting for this bot to connect. The group was paused.')), timeoutMs);
    });
  }
  async function startGroup() {
    if (batchRunning) return;
    const candidates = accounts.filter(account => !['online', 'connecting', 'recovering'].includes(account.status));
    const group = candidates.slice(0, Math.min(3, botSlotsRemaining));
    if (!group.length) { setError('No available profiles or bot slots for the next group.'); return; }
    if (!window.confirm('Start up to ' + group.length + ' bot(s), one at a time? Each account may require its own Microsoft device-code authorization. Only proceed if the server permits bot clients and alternate accounts.')) return;
    cancelBatch.current = false;
    setBatchRunning(true);
    setError('');
    try {
      for (let index = 0; index < group.length; index += 1) {
        if (cancelBatch.current) break;
        const account = group[index];
        setBatchProgress('Connecting ' + (index + 1) + '/' + group.length + ': ' + account.name + '. Complete Microsoft sign-in if prompted.');
        const online = waitForOnline(account.id);
        online.catch(() => undefined);
        setBusyId(account.id);
        try {
          await window.mcFinder.startBot(account.id);
          await online;
        } catch (error) {
          await window.mcFinder.stopBot(account.id).catch(() => undefined);
          throw new Error(account.name + ': ' + (error instanceof Error ? error.message : String(error)));
        } finally {
          setBusyId('');
          await onRefresh();
        }
        if (index < group.length - 1 && !cancelBatch.current) {
          setBatchProgress(account.name + ' connected. Waiting 5 seconds before the next bot…');
          await new Promise(resolve => setTimeout(resolve, 5000));
        }
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBatchRunning(false);
      setBatchProgress(cancelBatch.current ? 'Queued starts cancelled. Already connected bots remain online.' : '');
      await onRefresh();
    }
  }
  function cancelGroup() {
    cancelBatch.current = true;
    setBatchProgress('Cancelling after the current connection attempt…');
  }
  async function stop(accountId: string) {
    setBusyId(accountId); setError('');
    try { await window.mcFinder.stopBot(accountId); await onRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusyId(''); }
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!selectedId || !draft.trim()) return;
    try { await window.mcFinder.sendChat(selectedId, draft); setDraft(''); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  return <section>
    <div className="page-heading"><div><div className="eyebrow">LIVE CONNECTIONS</div><h1>Bot manager</h1><p>Manage independent Minecraft client sessions, inspect each connection state, and use per-bot chat.</p></div><span className="subtle-tag">{activeBotCount} / 30 ACTIVE</span></div>
    {error && <div className="error-banner">{error}</div>}
    {accounts.length === 0 ? <div className="panel empty-state"><div className="empty-icon">◈</div><h3>No saved profiles</h3><p>Add a Minecraft server profile before starting a bot.</p><button className="secondary-button" onClick={onGoAccounts}>Open accounts</button></div> :
      <div className="bot-layout">
        <div className="panel bot-list-panel"><div className="panel-head"><div><h3>Saved clients</h3><p>{accounts.length} profile{accounts.length === 1 ? '' : 's'}</p></div><div className="bot-group-actions">{batchRunning ? <button className="mini-button stop" onClick={cancelGroup}>Stop group</button> : <button className="mini-button start" disabled={botSlotsRemaining === 0 || !accounts.some(account => !['online', 'connecting', 'recovering'].includes(account.status))} onClick={startGroup}>Start group (max 3)</button>}<span className="subtle-tag">LOCAL</span></div></div>
          {accounts.map(account => <div key={account.id} className={selectedId === account.id ? 'bot-row selected' : 'bot-row'} onClick={() => setSelectedId(account.id)}>
            <div className="account-avatar">{account.name.slice(0,1).toUpperCase()}</div>
            <div className="account-main"><strong>{account.name}</strong><small>{account.host}:{account.port}</small><span className={'bot-state ' + account.status}>{account.status}</span></div>
            <div className="bot-controls">
              {account.status === 'online' || account.status === 'connecting' || account.status === 'recovering' ? <button className="mini-button stop" disabled={busyId === account.id} onClick={e => { e.stopPropagation(); stop(account.id); }}>Stop</button> :
                <button className="mini-button start" disabled={busyId === account.id || botSlotsRemaining === 0} onClick={e => { e.stopPropagation(); start(account.id); }}>{busyId === account.id ? '…' : 'Start'}</button>}
            </div>
          </div>)}
          {batchProgress && <div className="bot-safety-note" role="status">{batchProgress}</div>}
          <div className="bot-safety-note">Group start connects one bot at a time, waits for it to become online, then waits 5 seconds before the next. A connection timeout or error pauses the queue. Active sessions: {activeBotCount}/30. {botSlotsRemaining} slot(s) available. The 30-session limit is a software ceiling, not a performance guarantee; increase bot count gradually and stop if CPU, RAM, or server limits are reached. Only connect to servers that explicitly permit bot clients. Discovery and movement stay off until separately enabled.</div>
        </div>
        <div className="panel chat-panel"><div className="panel-head"><div><h3>{selected ? selected.name : 'Bot chat'}</h3><p>{selected ? selected.host + ':' + selected.port : 'Select a client'}</p></div><span className={'connection-badge ' + (selected?.status || 'offline')}>● {selected?.status || 'offline'}</span></div>
          <div className="chat-log">{messages.length === 0 ? <div className="chat-empty"><span>⌁</span><strong>No chat activity</strong><small>Start a client to see server messages here.</small></div> : messages.map((message, index) => <div key={message.at + index} className={'chat-message ' + message.direction}><time>{new Date(message.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time><p>{message.message}</p></div>)}</div>
          <form className="chat-compose" onSubmit={send}><input value={draft} onChange={e => setDraft(e.target.value)} placeholder={selected?.status === 'online' ? 'Send a chat message or command…' : 'Connect a bot to enable chat'} disabled={selected?.status !== 'online'} maxLength={256}/><button className="primary-button" disabled={selected?.status !== 'online' || !draft.trim()}>Send ↗</button></form>
        </div>
      </div>}
    {authCode && <div className="modal-backdrop"><div className="modal auth-modal"><div className="eyebrow">MICROSOFT DEVICE SIGN-IN</div><h2>Authorize {authCode.accountName || 'this Minecraft account'}</h2><p>Open the official Microsoft link, enter the code below, and complete sign-in. MC Finder never asks for your password.</p><div className="device-code">{authCode.code}</div><div className="modal-actions"><button className="secondary-button" onClick={() => window.mcFinder.copyText(authCode.code)}>Copy code</button><button className="primary-button" onClick={() => window.mcFinder.openMicrosoftLink()}>Open Microsoft sign-in ↗</button></div><button className="text-button" onClick={() => setAuthCode(null)}>Dismiss</button></div></div>}
  </section>;
}
