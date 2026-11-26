import { useEffect, useState, type FormEvent } from 'react';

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
  const [authCode, setAuthCode] = useState<{ code: string; uri: string; expiresIn?: number } | null>(null);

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
      if (event.accountId !== selectedId) return;
      if (event.type === 'chat' && event.message) {
        setMessages(current => [...current, {
          direction: event.direction || 'incoming',
          message: event.message || '',
          at: event.at
        }].slice(-200));
      }
      if (event.type === 'auth-code' && event.userCode) {
        setAuthCode({ code: event.userCode, uri: event.verificationUri || 'https://www.microsoft.com/link', expiresIn: event.expiresIn });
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
        <div className="panel bot-list-panel"><div className="panel-head"><div><h3>Saved clients</h3><p>{accounts.length} profile{accounts.length === 1 ? '' : 's'}</p></div><span className="subtle-tag">LOCAL</span></div>
          {accounts.map(account => <div key={account.id} className={selectedId === account.id ? 'bot-row selected' : 'bot-row'} onClick={() => setSelectedId(account.id)}>
            <div className="account-avatar">{account.name.slice(0,1).toUpperCase()}</div>
            <div className="account-main"><strong>{account.name}</strong><small>{account.host}:{account.port}</small><span className={'bot-state ' + account.status}>{account.status}</span></div>
            <div className="bot-controls">
              {account.status === 'online' || account.status === 'connecting' || account.status === 'recovering' ? <button className="mini-button stop" disabled={busyId === account.id} onClick={e => { e.stopPropagation(); stop(account.id); }}>Stop</button> :
                <button className="mini-button start" disabled={busyId === account.id || botSlotsRemaining === 0} onClick={e => { e.stopPropagation(); start(account.id); }}>{busyId === account.id ? '…' : 'Start'}</button>}
            </div>
          </div>)}
          <div className="bot-safety-note">Active sessions: {activeBotCount}/30. {botSlotsRemaining} slot(s) available. The 30-session limit is a software ceiling, not a performance guarantee; increase bot count gradually and stop if CPU, RAM, or server limits are reached. Only connect to servers that explicitly permit bot clients. Discovery and movement stay off until separately enabled.</div>
        </div>
        <div className="panel chat-panel"><div className="panel-head"><div><h3>{selected ? selected.name : 'Bot chat'}</h3><p>{selected ? selected.host + ':' + selected.port : 'Select a client'}</p></div><span className={'connection-badge ' + (selected?.status || 'offline')}>● {selected?.status || 'offline'}</span></div>
          <div className="chat-log">{messages.length === 0 ? <div className="chat-empty"><span>⌁</span><strong>No chat activity</strong><small>Start a client to see server messages here.</small></div> : messages.map((message, index) => <div key={message.at + index} className={'chat-message ' + message.direction}><time>{new Date(message.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time><p>{message.message}</p></div>)}</div>
          <form className="chat-compose" onSubmit={send}><input value={draft} onChange={e => setDraft(e.target.value)} placeholder={selected?.status === 'online' ? 'Send a chat message or command…' : 'Connect a bot to enable chat'} disabled={selected?.status !== 'online'} maxLength={256}/><button className="primary-button" disabled={selected?.status !== 'online' || !draft.trim()}>Send ↗</button></form>
        </div>
      </div>}
    {authCode && <div className="modal-backdrop"><div className="modal auth-modal"><div className="eyebrow">MICROSOFT DEVICE SIGN-IN</div><h2>Authorize this Minecraft account</h2><p>Open the official Microsoft link, enter the code below, and complete sign-in. MC Finder never asks for your password.</p><div className="device-code">{authCode.code}</div><div className="modal-actions"><button className="secondary-button" onClick={() => window.mcFinder.copyText(authCode.code)}>Copy code</button><button className="primary-button" onClick={() => window.mcFinder.openMicrosoftLink()}>Open Microsoft sign-in ↗</button></div><button className="text-button" onClick={() => setAuthCode(null)}>Dismiss</button></div></div>}
  </section>;
}
