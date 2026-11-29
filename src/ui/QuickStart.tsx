import { useEffect, useState } from 'react';

interface Props {
  accounts: AccountProfile[];
  onAdd: () => void;
  onRefresh: () => Promise<void>;
}

const STATUS_TR: Record<AccountProfile['status'], string> = {
  offline: 'Kapalı',
  connecting: 'Bağlanıyor',
  online: 'Bağlı',
  recovering: 'Yeniden bağlanıyor',
  error: 'Hata'
};

function message(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/** Simple "add a character, connect, start searching" flow shown on the Dashboard. */
export default function QuickStart({ accounts, onAdd, onRefresh }: Props) {
  const [busyId, setBusyId] = useState('');
  const [searching, setSearching] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [authCode, setAuthCode] = useState<{ code: string; uri: string; name: string } | null>(null);

  useEffect(() => {
    const unsubscribe = window.mcFinder.onBotEvent(event => {
      if (event.type === 'auth-code' && event.userCode) {
        const name = accounts.find(account => account.id === event.accountId)?.name || 'Hesap';
        setAuthCode({ code: event.userCode, uri: event.verificationUri || 'https://www.microsoft.com/link', name });
      }
      if (event.type === 'status' && (event.status === 'online' || event.status === 'offline')) setAuthCode(null);
      if (event.type === 'status' && event.status === 'offline') {
        setSearching(current => {
          if (!current.has(event.accountId)) return current;
          const next = new Set(current); next.delete(event.accountId); return next;
        });
      }
    });
    return unsubscribe;
  }, [accounts]);

  async function run(id: string, action: () => Promise<unknown>) {
    setBusyId(id); setError('');
    try { await action(); await onRefresh(); }
    catch (reason) { setError(message(reason)); }
    finally { setBusyId(''); }
  }

  const toggleBot = (account: AccountProfile) => run(account.id, () =>
    account.status === 'offline' || account.status === 'error' ? window.mcFinder.startBot(account.id) : window.mcFinder.stopBot(account.id));

  async function toggleSearch(account: AccountProfile) {
    const isSearching = searching.has(account.id);
    await run(account.id, async () => {
      if (isSearching) await window.mcFinder.stopDiscovery(account.id);
      else await window.mcFinder.startRtpDiscovery(account.id);
    });
    setSearching(current => {
      const next = new Set(current);
      if (isSearching) next.delete(account.id); else next.add(account.id);
      return next;
    });
  }

  const anyOnline = accounts.some(account => account.status === 'online');
  const steps = [
    { label: '1. Karakter ekle', done: accounts.length > 0 },
    { label: '2. Bağlan', done: anyOnline },
    { label: '3. Aramayı başlat', done: searching.size > 0 }
  ];

  return <div className="panel quick-start">
    <div className="panel-head"><div><h3>Hızlı Başlangıç</h3><p>Karakter ekle, bağlan, aramayı başlat.</p></div></div>
    <div className="qs-steps">{steps.map(step => <span key={step.label} className={step.done ? 'qs-step done' : 'qs-step'}>{step.done ? '✓ ' : ''}{step.label}</span>)}</div>
    {authCode && <div className="notice"><strong>{authCode.name}: Microsoft girişi gerekli.</strong> {authCode.uri} adresini aç ve şu kodu gir: <b>{authCode.code}</b></div>}
    {error && <div className="notice">Hata: {error}</div>}
    {accounts.length === 0 && <div className="activity-empty"><p>Henüz karakter yok.</p><button className="primary-button" onClick={onAdd}>＋ Karakter ekle</button></div>}
    {accounts.map(account => {
      const online = account.status === 'online';
      const on = account.status !== 'offline' && account.status !== 'error';
      const isSearching = searching.has(account.id);
      const busy = busyId === account.id;
      return <div className="qs-row" key={account.id}>
        <div className="qs-info"><b>{account.name}</b><span>{account.host}:{account.port} · {STATUS_TR[account.status]}</span></div>
        <div className="qs-actions">
          <button className={on ? 'qs-switch on' : 'qs-switch'} disabled={busy} onClick={() => toggleBot(account)}>{busy ? '…' : on ? 'Durdur' : 'Başlat'}</button>
          <button className="qs-search" disabled={busy || !online} title={online ? '' : 'Önce karakteri bağla'} onClick={() => toggleSearch(account)}>{isSearching ? 'Aramayı durdur' : 'Aramayı başlat'}</button>
        </div>
      </div>;
    })}
    <p className="qs-note">Arama, RTP komutuyla yeni bölgelere geçip yalnızca yüklenen blokları tarar. RTP komutunu Ayarlar'dan sunucuna göre düzenle.</p>
  </div>;
}
