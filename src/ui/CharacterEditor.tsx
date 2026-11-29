import { useEffect, useState, type FormEvent } from 'react';

type Tab = 'general' | 'login' | 'automation' | 'connection' | 'notifications' | 'advanced';
type Props = { account?: AccountProfile; onClose: () => void; onSaved: (account: AccountProfile) => void };
const TOGGLE_HINTS: Record<string, string> = {
  'Otomatik giriş': 'Sunucu giriş isterse şifrelenmiş şifreyle tek bir komut gönderir.',
  'Otomatik kayıt': 'Sunucu kayıt isterse şifrelenmiş şifreyle tek bir komut gönderir.',
  'Giriş komutlarını yavaşlat': 'Sunucu komutları çok hızlı gelince reddediyorsa aç.',
  'Zamanlanmış AFK komutları': 'Ek AFK komutlarını belirli aralıkla gönderir.',
  'Hareketli Anti-AFK (kısa rastgele hareket)': 'Yalnızca boştayken kısa hareket eder; keşif, RTP ve ölümde durur. Birçok sunucu bunu yasaklar, kuralları kontrol et.',
  'Otomatik yemek yeme': 'Açlık düşünce envanterdeki yiyeceği yer.',
  'Otomatik tıklayıcı (kol sallama)': 'Belirli aralıkla kolunu sallar; blok kırmaz, eşya kullanmaz.',
  'Otomatik komut': 'Komut listesini belirli aralıkla sırayla gönderir.',
  'Yapay zekâ ile cevap ver': 'Bu sürümde yapay zekâ bağlantısı yok, bu seçenek etkisizdir.',
  'Otomatik yeniden bağlan': 'Bot düşerse belirlenen gecikmeyle yeniden bağlanır.',
  'Otomatik yeniden doğ': 'Bot ölürse yeniden doğmayı dener.',
  'Düşük güç modu': 'Daha az kaynak kullanmak için tasarlandı; etkisi henüz doğrulanmadı.',
  'Çevrimdışı kalınca 60 saniye sonra bildir': 'Bot 60 saniye bağlı değilse bildirim kaydı oluşturur.',
  'Can düşünce bildir': 'Can eşiğin veya altına düşünce bildirir.',
  'Özel mesaj gelince bildir (Java)': 'Mesajın içeriği bildirime kopyalanmaz.',
  'Oyuncu yaklaşınca bildir (Java)': 'Yaklaşma mesafesi 8 bloktur.',
  'Oyuncu yaklaşınca botu güvenli durdur': 'Açıksa botun otomatik keşfi de durur.',
  'Doğrulama / CAPTCHA geldiğinde durdur ve haber ver': 'Sunucu kod isterse otomasyon durur ve sana haber verilir. Hiçbir şey otomatik cevaplanmaz.'
};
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
  const [showPassword, setShowPassword] = useState(false);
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
        if (account && !passwordEncryptionAvailable) throw new Error('Windows güvenli depolama kullanılamıyor. Sunucu şifresi kaydedilmedi.');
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
  const field = (label: string, value: string | number, onChange: (value: string) => void, placeholder = '', hint = '') =>
    <label className="editor-field"><span>{label}</span><input value={String(value)} onChange={event => onChange(event.target.value)} placeholder={placeholder}/>{hint && <small className="editor-hint">{hint}</small>}</label>;
  const toggle = (label: string, checked: boolean, onChange: (value: boolean) => void) =>
    <label className="editor-toggle"><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)}/><span className="editor-toggle-text"><span>{label}</span>{TOGGLE_HINTS[label] && <small className="editor-hint">{TOGGLE_HINTS[label]}</small>}</span></label>;

  return <div className="modal-backdrop"><form className="modal character-editor" onSubmit={save}>
    <div className="eyebrow">BOT PROFİLİ</div>
    <h2>{account ? 'Botu düzenle' : 'Yeni bot ekle'}</h2>
    <div className="type-switch small editor-tabs">
      {(['general','login','automation','connection','notifications','advanced'] as Tab[]).map(item => <button type="button" key={item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)}>{({ general: 'Genel', login: 'Giriş ve geçiş', automation: 'Modüller', connection: 'Bağlantı', notifications: 'Bildirimler', advanced: 'Gelişmiş' } as Record<Tab,string>)[item]}</button>)}
    </div>
    {tab === 'general' && <div className="editor-grid">
      {field('Botun adı', name, setName, 'Botum')}
      <div className="editor-field"><span>Giriş türü</span><div className="type-switch">{(['offline', 'microsoft'] as const).map(kind => <button type="button" key={kind} className={authType === kind ? 'active' : ''} onClick={() => setAuthType(kind)}>{authType === kind ? '✓ ' : ''}{kind === 'offline' ? 'Sadece kullanıcı adı' : 'Microsoft'}</button>)}</div><small className="editor-hint">{authType === 'offline' ? 'Korsan / çevrimdışı sunucular için. Sadece bir ad yaz.' : 'Resmi Microsoft cihaz kodu ile giriş yapılır.'}</small></div>
      {authType === 'offline' && field('Minecraft kullanıcı adı', username, setUsername, 'OyuncuAdi')}
      {field('Sunucu adresi', host, setHost, 'play.ornek.net')}
      {field('Port', port, setPort, '25565')}
      {field('Minecraft sürümü', version, setVersion, '1.21.11')}
      {authType === 'microsoft' && <p className="bot-safety-note editor-wide">Microsoft girişi resmi cihaz kodu ile yapılır. Microsoft şifreni buraya yazma.</p>}
      <label className="editor-field editor-wide"><span>Sunucudaki /login şifren (Microsoft şifren değil)</span><input type={showPassword ? 'text' : 'password'} value={password} onChange={event => { setPassword(event.target.value); setClearPassword(false); }} autoComplete="new-password" placeholder={passwordConfigured ? 'Güvenle kayıtlı — değiştirmek için yenisini yaz' : 'İsteğe bağlı sunucu şifresi'}/><button type="button" className="mini-button" onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Gizle' : 'Göster'}</button>{passwordConfigured && <button type="button" className="mini-button stop" onClick={() => { setPassword(''); setClearPassword(true); }}>Kayıtlı şifreyi sil</button>}</label>
      <p className="bot-safety-note editor-wide">{passwordConfigured ? 'Şifre bu cihazda şifreli saklanır.' : 'Kayıtlı şifre yok.'} {account ? (passwordEncryptionAvailable ? 'Windows güvenli depolama kullanılabilir.' : 'Güvenli depolama kullanılamıyor; şifre kaydı kapalı.') : 'Şifre kaydederken güvenli depolama denetlenir.'} Otomatik giriş/kayıt açıksa Minecraft sunucusuna gönderilir.</p>
    </div>}
    {tab === 'login' && <div className="editor-grid">
      {toggle('Otomatik giriş', settings.login.autoLogin, value => patch('login', { autoLogin: value }))}
      {field('Giriş komutu şablonu', settings.login.loginCommand, value => patch('login', { loginCommand: value }))}
      {toggle('Otomatik kayıt', settings.login.autoRegister, value => patch('login', { autoRegister: value }))}
      {field('Kayıt komutu şablonu', settings.login.registerCommand, value => patch('login', { registerCommand: value }))}
      <p className="bot-safety-note editor-wide">Doğrulama ve CAPTCHA hiçbir zaman otomatik çözülmez.</p>
      <div className="editor-field editor-wide"><span>Sunucuya geçiş yöntemi</span><div className="type-switch">{([['none', 'Kapalı'], ['command', 'Komut ile'], ['gui', 'Menü / GUI (aktif değil)']] as const).map(([mode, text]) => <button type="button" key={mode} className={settings.login.transferMode === mode ? 'active' : ''} onClick={() => patch('login', { transferMode: mode })}>{text}</button>)}</div></div>
      {field('Sunucuya geçiş komutu (ör. /skyblock)', settings.login.transferCommand, value => patch('login', { transferCommand: value }), '/skyblock', 'Boş bırakırsan komut gönderilmez. Komut, giriş tamamlandıktan sonra gönderilir.')}
      {field('İkinci menü hedefi', settings.login.secondMenuTarget, value => patch('login', { secondMenuTarget: value }))}
      {field('Komut gecikmesi (ms)', settings.login.commandDelayMs, value => patch('login', { commandDelayMs: Number(value) }))}
      {toggle('Giriş komutlarını yavaşlat', settings.login.slowLogin, value => patch('login', { slowLogin: value }))}
      <label className="editor-field editor-wide"><span>Ek AFK komutları (satır satır)</span><textarea rows={4} value={settings.login.extraAfkCommands.join('\n')} onChange={event => patch('login', { extraAfkCommands: event.target.value.split('\n').slice(0,20) })}/></label>
    </div>}
    {tab === 'automation' && <div className="editor-grid">
      {toggle('Zamanlanmış AFK komutları', settings.automation.antiAfk, value => patch('automation', { antiAfk: value }))}
      {toggle('Hareketli Anti-AFK (kısa rastgele hareket)', settings.automation.movementAntiAfk, value => patch('automation', { movementAntiAfk: value }))}
      {field('Hareket aralığı (saniye, 15–300)', settings.automation.movementAntiAfkIntervalSeconds, value => patch('automation', { movementAntiAfkIntervalSeconds: Number(value) }))}
      {field('Hareket süresi (ms, 300–1500)', settings.automation.movementAntiAfkDurationMs, value => patch('automation', { movementAntiAfkDurationMs: Number(value) }))}
      {field('AFK komut aralığı (saniye)', settings.automation.antiAfkIntervalSeconds, value => patch('automation', { antiAfkIntervalSeconds: Number(value) }))}
      {toggle('Otomatik yemek yeme', settings.automation.autoEat, value => patch('automation', { autoEat: value }))}
      {toggle('Otomatik tıklayıcı (kol sallama)', settings.automation.autoClicker, value => patch('automation', { autoClicker: value }))}
      {toggle('Otomatik komut', settings.automation.autoCommands, value => patch('automation', { autoCommands: value }))}
      {toggle('Yapay zekâ ile cevap ver', settings.automation.aiChat, value => patch('automation', { aiChat: value }))}
      <p className="bot-safety-note editor-wide">Modüller yalnızca bot oyundayken çalışır. AFK komutları “Giriş ve geçiş” sekmesindeki listeyi kullanır.</p>
    </div>}
    {tab === 'connection' && <div className="editor-grid">
      {toggle('Otomatik yeniden bağlan', settings.connection.autoReconnect, value => patch('connection', { autoReconnect: value }))}
      {toggle('Otomatik yeniden doğ', settings.connection.autoRespawn, value => patch('connection', { autoRespawn: value }))}
      {field('Yeniden bağlanma gecikmesi (saniye)', settings.connection.reconnectDelaySeconds, value => patch('connection', { reconnectDelaySeconds: Number(value) }))}
      {field('En fazla yeniden bağlanma denemesi', settings.connection.maxReconnectAttempts, value => patch('connection', { maxReconnectAttempts: Number(value) }))}
      {toggle('Düşük güç modu', settings.connection.lowPowerMode, value => patch('connection', { lowPowerMode: value }))}
      <p className="bot-safety-note editor-wide">Bu ayarlar yalnızca bu bota uygulanır.</p>
    </div>}
    {tab === 'notifications' && <div className="editor-grid">
      {toggle('Çevrimdışı kalınca 60 saniye sonra bildir', settings.notifications.offlineAfter60Seconds, value => patch('notifications', { offlineAfter60Seconds: value }))}
      {toggle('Can düşünce bildir', settings.notifications.lowHealth, value => patch('notifications', { lowHealth: value }))}
      {field('Can eşiği', settings.notifications.lowHealthThreshold, value => patch('notifications', { lowHealthThreshold: Number(value) }))}
      {toggle('Özel mesaj gelince bildir (Java)', settings.notifications.privateMessage, value => patch('notifications', { privateMessage: value }))}
      {toggle('Oyuncu yaklaşınca bildir (Java)', settings.notifications.nearbyPlayer, value => patch('notifications', { nearbyPlayer: value }))}
      {toggle('Doğrulama / CAPTCHA geldiğinde durdur ve haber ver', settings.notifications.pauseOnVerification, value => patch('notifications', { pauseOnVerification: value }))}
      {toggle('Oyuncu yaklaşınca botu güvenli durdur', settings.notifications.stopWhenPlayerNearby, value => patch('notifications', { stopWhenPlayerNearby: value }))}
      <p className="bot-safety-note editor-wide">Bu bildirimler yerel olarak kaydedilir.</p>
    </div>}
    {tab === 'advanced' && <div className="editor-grid">
      {field('Bot grubu', settings.advanced.group, value => patch('advanced', { group: value }))}
      {field('Notlar', settings.advanced.notes, value => patch('advanced', { notes: value }))}
      <p className="bot-safety-note editor-wide">Bot ayarları diğer botlardan bağımsız saklanır.</p>
    </div>}
    {error && <div className="error-banner">{error}</div>}
    <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose} disabled={saving}>İptal</button><button className="primary-button" disabled={saving || !settingsLoaded}>{saving ? 'Kaydediliyor…' : !settingsLoaded ? 'Yükleniyor…' : 'Botu kaydet'}</button></div>
  </form></div>;
}
