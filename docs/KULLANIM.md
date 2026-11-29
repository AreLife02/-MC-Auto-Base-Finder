# MC Auto Base Finder — Kullanım Talimatı

> **Durum:** Aşağıdaki adımlar kaynak koda ve README'ye dayanır. Gerçek Minecraft sunucusunda ve temiz bir Windows 11 kurulumunda henüz doğrulanmamıştır. Bir adım beklediğin gibi çalışmazsa bunu hata olarak bildir.

## 1. Kurulum
1. GitHub Actions'taki son başarılı çalışmanın **Artifacts** bölümünden Windows installer'ı indir (veya PC'de `npm run dist:win` çalıştır; çıktı `release/` klasörüne yazılır).
2. Installer'ı çalıştır, kurulum klasörünü seç ve bitir.
3. Uygulamayı aç. Sol menüde şu sayfalar bulunur: **Dashboard, Accounts, Bot Manager, Discovery, Base Finder, Map, Notifications, Settings**.

## 2. Hesap (profil) ekleme — Accounts
- **Microsoft hesabı:** profili ekle, bağlanırken ekrana gelen cihaz kodunu Microsoft giriş sayfasına gir. Token'lar yalnızca bu bilgisayarda, şifreli saklanır.
- **Offline hesap:** yalnızca oyuncu adı yeterlidir. Sunucu `online-mode=false` olmalıdır. Birden çok ad virgül veya satır ile toplu eklenebilir (en fazla 30).
- Karakter ayarlarında sunucu şifresi (otomatik giriş), yeniden bağlanma, bildirim kuralları ve RTP komutu profil başına ayarlanır. Şifre ayar dosyasına yazılmaz.

## 3. Bağlanma — Bot Manager
- Bağlan, bağlantıyı kes ve yeniden bağlan kontrolleri buradadır. Sohbet ve komut girişi bağlı hesap için çalışır.
- Aynı anda en fazla 30 oturum açılabilir. Bu bir performans garantisi değildir; önce tek botla dene.
- Yeniden bağlanma en fazla 5 denemedir. Sunucu botu atarsa (kick) otomatik yeniden bağlanma durur.

## 4. Otomatik RTP ve tarama — Discovery
1. Botu sunucuya bağla.
2. Profildeki **RTP komutunu** sunucunun gerçek komutuyla eşleştir (ör. `/rtp`). Komut sunucuya göre değişir, uygulama doğru olduğunu varsaymaz.
3. Discovery sayfasında sürekli RTP taramasını başlat. Döngü: komut gönder → gerçekten konum/boyut değişti mi kontrol et → yeni alanın yüklenmesini bekle → tara → 30 saniye bekle → tekrar.
4. İstediğin an durdurabilirsin. Zaman aşımı, ölüm, kopma veya hata olursa döngü kontrollü şekilde durur.
5. Tarama yalnızca istemcinin zaten aldığı ve yüklediği blokları inceler. Spawner, sandık, tuzaklı sandık, fıçı ve shulker kutusu aranır.

## 5. Sonuçlar
- **Discovery:** bulunan hedefler, arama ve filtre, sayfalama.
- **Base Finder:** yakın hedeflerin kümelenmesiyle oluşan bölgeler, puanlarıyla ve puanın nedenleriyle sıralanır. Puan olasılıktır; oyuncu üssü olduğunu **kanıtlamaz**.
- **Map:** hedefler, bölgeler, botun konumu ve rota X/Z haritasında gösterilir. Yalnızca botun gördüğü veriler çizilir.
- Kayıtlar uygulama kapansa da korunur; tekrarlayan koordinatlar tek kayıt olarak tutulur.

## 6. Bildirimler
- **Notifications:** hedef bulma, yüksek öncelikli bölge, RTP sonucu, bağlantı durumu gibi olayların kalıcı geçmişi.
- **Discord (isteğe bağlı):** profil başına webhook adresi girilir. Adres Windows güvenli depolamasıyla şifrelenir ve GitHub'a gönderilmez. Bildirim gönderimi başarısız olursa tarama durmaz.

## 7. Gizlilik ve güvenlik
- Token, şifre ve webhook adreslerini asla paylaşma veya commit etme. Bu verileri içeren günlükleri başkalarıyla paylaşma.
- Uygulama gizli veya yüklenmemiş chunk verisine erişmez, anti-cheat atlatmaz. Sunucunun kuralları senin sorumluluğundadır.

## 8. Bilinen sınırlamalar
README'deki "Known limitations" bölümüne bakın. Özet: gerçek sunucu doğrulaması yok, çoklu bot ölçümü yapılmadı, yürüyüş planlayıcı temkinli ve basittir, koordinasyon tek uygulama içindedir.
