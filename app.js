'use strict';
(() => {
  // ---------- Sabitler ----------
  const KEY = 'cepdefteri.v1';
  const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const AY_KISA = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const KART_RENK = ['#0f6e62', '#2f5d8a', '#b8891a', '#7a4e8c', '#5b7083', '#3e8a4f', '#9a5b3c'];
  const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const KATEGORI = [
    ['Market', '#0f6e62'], ['Yemek', '#b8891a'], ['Ulaşım', '#2f5d8a'], ['Fatura', '#5b7083'],
    ['Kira', '#1d2b36'], ['Sağlık', '#3e8a4f'], ['Giyim', '#7a4e8c'], ['Eğlence', '#c0577a'], ['Diğer', '#9aa7a2'],
  ];
  const KAT_RENK = Object.fromEntries(KATEGORI);

  // ---------- Telefon uygulaması mı? ----------
  // App Store / Google Play paketinde (Capacitor) çalışırken telefonun kendi özelliklerine
  // (bildirim, titreşim, paylaşma, geri tuşu) erişilir. Web sürümünde bunlar boş kalır.
  const CAP = window.Capacitor;
  const IS_NATIVE = !!(CAP && typeof CAP.isNativePlatform === 'function' && CAP.isNativePlatform());
  const nativePlugin = (name) => (IS_NATIVE && typeof CAP.registerPlugin === 'function' ? CAP.registerPlugin(name) : null);
  const LN = nativePlugin('LocalNotifications');
  const Haptics = nativePlugin('Haptics');
  const Filesystem = nativePlugin('Filesystem');
  const Share = nativePlugin('Share');
  const AppPlugin = nativePlugin('App');
  let reminderTimer = null; // hatırlatmaları kısa bir gecikmeyle yeniden kurmak için

  // ---------- Küçük yardımcılar ----------
  const $ = (s, r = document) => r.querySelector(s);
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // Android'de kısa bir titreşim; desteklemeyen telefonda sessizce geçer.
  const buzz = (ms = 12) => {
    try {
      if (Haptics) Haptics.impact({ style: 'LIGHT' }).catch(() => {});
      else if (navigator.vibrate) navigator.vibrate(ms);
    } catch (e) { /* desteklenmiyor */ }
  };

  // Alttaki kısa bilgi balonu. undo verilirse "Geri al" düğmesi de çıkar.
  let toastTimer = null;
  function toast(text, undo) {
    const btn = $('#toast-undo');
    $('#toast-text').textContent = text;
    btn.hidden = !undo;
    btn.onclick = undo ? () => { hideToast(); undo(); buzz(); } : null;
    $('#toast').hidden = false;
    document.body.classList.add('has-toast');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, undo ? 6000 : 3500);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    $('#toast').hidden = true;
    document.body.classList.remove('has-toast');
  }

  // Tarayıcının "localhost diyor ki" kutusu yerine uygulamanın kendi onay penceresi.
  function askConfirm(title, text, okLabel) {
    const d = $('#dlg-confirm');
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    $('#confirm-ok').textContent = okLabel;
    d.returnValue = '';
    d.showModal();
    return new Promise((res) => d.addEventListener('close', () => res(d.returnValue === 'yes'), { once: true }));
  }
  const round2 = (x) => Math.round(x * 100) / 100;

  const tl0 = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 });
  const tl2 = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const tl = (v) => (Math.abs(v) >= 1000 || Number.isInteger(v) ? tl0 : tl2).format(v);
  function pct(x, signed = false) {
    const s = Math.abs(x * 100).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const sign = x < 0 ? '−' : signed && x > 0 ? '+' : '';
    return sign + '%' + s;
  }
  function compact(v) {
    if (v <= 0) return '';
    if (v >= 1000) return (v / 1000).toLocaleString('tr-TR', { maximumFractionDigits: v >= 100000 ? 0 : 1 }) + ' bin';
    return Math.round(v).toLocaleString('tr-TR');
  }
  const fmtInput = (n) => n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });

  // "1.250,50", "1250.5", "12.000" gibi Türkçe yazımları sayıya çevirir.
  function parseNum(s) {
    if (s == null) return NaN;
    s = String(s).trim().replace(/\s|₺|tl/gi, '');
    if (!s) return NaN;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  // ---------- Ay hesapları ("2026-12" biçimi) ----------
  const ymOf = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const ymParts = (ym) => ym.split('-').map(Number);
  function addM(ym, n) {
    const [y, m] = ymParts(ym);
    const t = y * 12 + (m - 1) + n;
    return Math.floor(t / 12) + '-' + String((t % 12) + 1).padStart(2, '0');
  }
  function diffM(a, b) {
    const [y1, m1] = ymParts(a), [y2, m2] = ymParts(b);
    return (y2 * 12 + m2) - (y1 * 12 + m1);
  }
  const ymLong = (ym) => { const [y, m] = ymParts(ym); return AYLAR[m - 1] + ' ' + y; };
  const ayAdi = (ym) => AYLAR[ymParts(ym)[1] - 1];
  const NOW = ymOf(new Date());
  const dateStr = (d) => ymOf(d) + '-' + String(d.getDate()).padStart(2, '0');
  const TODAY = dateStr(new Date());
  const YESTERDAY = dateStr(new Date(Date.now() - 864e5));
  const daysInMonth = (ym) => { const [y, m] = ymParts(ym); return new Date(y, m, 0).getDate(); };
  function dayLabel(ds) {
    if (ds === TODAY) return 'Bugün';
    if (ds === YESTERDAY) return 'Dün';
    const [y, m, d] = ds.split('-').map(Number);
    return `${d} ${AYLAR[m - 1]} ${GUNLER[new Date(y, m - 1, d).getDay()]}`;
  }

  // ---------- TÜFE endeksi ----------
  const T = window.TUFE;
  const IDX = {};
  let FIRST = null, LAST = null;
  (() => {
    const years = Object.keys(T.yillar).map(Number).sort((a, b) => a - b);
    let level = 100;
    FIRST = years[0] + '-01';
    IDX[addM(FIRST, -1)] = level;
    for (const y of years) {
      T.yillar[y].forEach((r, i) => {
        const ym = y + '-' + String(i + 1).padStart(2, '0');
        level *= 1 + r / 100;
        IDX[ym] = level;
        LAST = ym;
      });
    }
  })();
  const idx = (ym) => (IDX[ym] != null ? IDX[ym] : null);
  const yoy = (ym) => { const a = idx(addM(ym, -12)), b = idx(ym); return a && b ? b / a - 1 : null; };

  // ---------- Kayıt ----------
  // Eksik alanları tamamlar; eski sürümlerin yedekleri de böylece açılır.
  function normalize(s) {
    s = s || {};
    return {
      v: 1,
      harcamalar: Array.isArray(s.harcamalar) ? s.harcamalar : [],
      taksitler: Array.isArray(s.taksitler) ? s.taksitler : [],
      sepet: Array.isArray(s.sepet) ? s.sepet : [],
      butce: s.butce && s.butce.tutar > 0 ? { tutar: s.butce.tutar, taksitDahil: s.butce.taksitDahil !== false } : null,
      sonKategori: KAT_RENK[s.sonKategori] ? s.sonKategori : 'Market',
      ipucuKapali: !!s.ipucuKapali,
      hatirlat: { taksit: !!(s.hatirlat && s.hatirlat.taksit), gunluk: !!(s.hatirlat && s.hatirlat.gunluk) },
    };
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 1) return normalize(s);
    } catch (e) { /* bozuk kayıt: boş başla */ }
    return normalize(null);
  }
  let state = load();
  let saveWarned = false;
  function save() {
    queueReminderSync();
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) {
      if (!saveWarned) { saveWarned = true; toast('Bu tarayıcı verileri kaydetmiyor. Gizli sekmedeysen normal bir sekmede aç.'); }
    }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // ---------- Ay seçici (ay + yıl açılır listeleri) ----------
  function monthPicker(el, { value, minYM, maxYM }) {
    el.textContent = '';
    const ms = h('select', { 'aria-label': 'Ay' });
    const ys = h('select', { 'aria-label': 'Yıl' });
    AYLAR.forEach((a, i) => ms.add(new Option(a, String(i + 1).padStart(2, '0'))));
    for (let y = ymParts(minYM)[0]; y <= ymParts(maxYM)[0]; y++) ys.add(new Option(String(y), String(y)));
    el.append(ms, ys);
    const clamp = (ym) => (ym < minYM ? minYM : ym > maxYM ? maxYM : ym);
    const api = {
      get: () => clamp(ys.value + '-' + ms.value),
      set: (ym) => { const [y, m] = ymParts(clamp(ym)); ys.value = String(y); ms.value = String(m).padStart(2, '0'); },
      onchange: (fn) => { ms.addEventListener('change', fn); ys.addEventListener('change', fn); },
    };
    api.set(value);
    return api;
  }

  // =================================================================
  // TAKSİTLER
  // =================================================================
  const aylik = (t) => t.total / t.count;
  const lastMonth = (t) => addM(t.first, t.count - 1);
  const payIn = (t, ym) => { const d = diffM(t.first, ym); return d >= 0 && d < t.count ? aylik(t) : 0; };
  function status(t) {
    const d = diffM(t.first, NOW);
    if (d < 0) return { state: 'upcoming' };
    if (d >= t.count) return { state: 'done' };
    return { state: 'active', current: d + 1 };
  }
  // Bu ayın taksiti dahil, kalan tutar
  const remaining = (t) => { const d = diffM(t.first, NOW); const left = d < 0 ? t.count : Math.max(0, t.count - d); return left * aylik(t); };
  const cardKey = (t) => (t.kart || '').trim() || 'Kart yazılmadı';
  function cardColors() {
    const map = new Map();
    for (const t of state.taksitler) {
      const k = cardKey(t);
      if (!map.has(k)) map.set(k, KART_RENK[map.size % KART_RENK.length]);
    }
    return map;
  }

  let selMonth = NOW;

  function renderTaksit() {
    const list = state.taksitler;
    const colors = cardColors();
    const months = Array.from({ length: 12 }, (_, i) => addM(NOW, i));
    const perMonth = months.map((m) => {
      const byCard = new Map();
      let total = 0;
      for (const t of list) {
        const v = payIn(t, m);
        if (v > 0) { const k = cardKey(t); byCard.set(k, (byCard.get(k) || 0) + v); total += v; }
      }
      return { m, total, byCard };
    });
    const max = Math.max(0, ...perMonth.map((x) => x.total));
    // "En yoğun ay" yalnızca aylar arasında gerçek bir fark varsa işaretlenir.
    const min = Math.min(...perMonth.map((x) => x.total));
    const heavy = max > 0 && max - min > 0.5 ? perMonth.find((x) => x.total === max).m : null;
    const active = list.filter((t) => status(t).state !== 'done');
    const done = list.filter((t) => status(t).state === 'done');
    const totalLeft = active.reduce((s, t) => s + remaining(t), 0);

    // Özet cümlesi
    const sum = $('#taksit-summary');
    if (!list.length) {
      sum.textContent = 'Taksitle aldığın şeyleri buraya yaz. Önümüzdeki 12 ayda her ay kartlarından toplam ne kadar çıkacağını tek bakışta gör.';
    } else if (!active.length) {
      sum.textContent = 'Devam eden taksitin yok. Yeni bir alışveriş yaptığında buraya ekle.';
    } else {
      const now = perMonth[0].total;
      sum.textContent = '';
      sum.append(
        ayAdi(NOW) + ' ayında kartlarından ', h('strong', {}, tl(now)), ' taksit çıkıyor. ',
        heavy && heavy !== NOW ? h('span', {}, 'Önümüzdeki 12 ayın en yoğunu ', h('strong', { class: 'loss' }, ymLong(heavy) + ': ' + tl(max)), '. ') : '',
        heavy === NOW ? 'Önümüzdeki 12 ayın en yoğun ayı bu ay. ' : '',
        'Kalan toplam taksitin ', h('strong', {}, tl(totalLeft)), '.'
      );
    }

    // Ay şeridi
    const strip = $('#taksit-strip');
    strip.textContent = '';
    $('#strip-wrap').hidden = !active.length;
    if (!months.includes(selMonth)) selMonth = NOW;
    perMonth.forEach(({ m, total, byCard }) => {
      const bar = h('span', { class: 'bar' });
      for (const [k, v] of byCard) {
        bar.append(h('span', { class: 'seg', style: `height:${(v / max) * 100}%;background:${colors.get(k)}` }));
      }
      const [y, mo] = ymParts(m);
      const col = h('button', {
        type: 'button', class: 'mcol' + (m === heavy ? ' heavy' : ''), 'aria-pressed': String(m === selMonth),
        'aria-label': `${ymLong(m)}: ${tl(total)}${m === heavy ? ', en yoğun ay' : ''}`,
        onclick: () => { selMonth = m; renderTaksit(); },
      },
        h('span', { class: 'amt' }, compact(total)),
        bar,
        h('span', { class: 'mname' }, AY_KISA[mo - 1]),
        h('span', { class: 'myear' }, mo === 1 || m === NOW ? String(y) : '')
      );
      strip.append(col);
    });

    // Seçili ayın dökümü
    const det = $('#month-detail');
    det.textContent = '';
    if (active.length) {
      const items = list.filter((t) => payIn(t, selMonth) > 0);
      const tot = items.reduce((s, t) => s + payIn(t, selMonth), 0);
      det.append(h('h3', {}, `${ymLong(selMonth)}: ${tl(tot)}`));
      if (items.length) {
        det.append(h('ul', {}, items.map((t) => h('li', {},
          h('span', {}, `${t.ad}, ${cardKey(t)}, ${diffM(t.first, selMonth) + 1}/${t.count}`),
          h('span', {}, tl(aylik(t)))
        ))));
      } else {
        det.append(h('p', { class: 'note' }, 'Bu ay taksit yok.'));
      }
    }

    // Listeler
    const ul = $('#taksit-list');
    ul.textContent = '';
    if (!active.length) {
      if (!$('#taksit-empty')) {
        ul.after(h('p', { class: 'empty', id: 'taksit-empty' }, 'Henüz taksit yok. "Taksit ekle" ile ilk alışverişini yaz.'));
      }
    } else {
      $('#taksit-empty')?.remove();
      [...active].sort((a, b) => lastMonth(a).localeCompare(lastMonth(b))).forEach((t) => ul.append(taksitRow(t, colors)));
    }
    const dl = $('#done-list');
    dl.textContent = '';
    $('#done-wrap').hidden = !done.length;
    [...done].sort((a, b) => lastMonth(b).localeCompare(lastMonth(a))).forEach((t) => dl.append(taksitRow(t, colors)));
  }

  function taksitRow(t, colors) {
    const st = status(t);
    let sub;
    if (st.state === 'active') sub = `${cardKey(t)}, ${st.current}/${t.count}. taksit`;
    else if (st.state === 'upcoming') sub = `${cardKey(t)}, başlangıç ${ymLong(t.first)}`;
    else sub = `${cardKey(t)}, bitiş ${ymLong(lastMonth(t))}`;
    return h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => openTaksit(t) },
      h('span', { class: 'dot', style: `background:${colors.get(cardKey(t))}` }),
      h('span', { class: 'title' }, t.ad),
      h('span', { class: 'amount' }, tl(aylik(t)) + ' /ay'),
      h('span', { class: 'sub' }, sub),
      h('span', { class: 'amount-sub' }, st.state === 'done' ? 'toplam ' + tl(t.total) : 'kalan ' + tl(remaining(t)))
    ));
  }

  // ---- Taksit formu ----
  let editingTaksit = null;
  let mpIlk = null;
  const fT = $('#form-taksit');

  function openTaksit(t) {
    editingTaksit = t || null;
    fT.reset();
    $('#dlg-taksit-title').textContent = t ? 'Taksiti düzenle' : 'Taksit ekle';
    $('#btn-taksit-sil').hidden = !t;
    $('#taksit-error').textContent = '';
    const dl = $('#kart-listesi');
    dl.textContent = '';
    [...new Set(state.taksitler.map((x) => (x.kart || '').trim()).filter(Boolean))].forEach((k) => dl.append(new Option(k)));
    let minYM = addM(NOW, -60);
    if (t && t.first < minYM) minYM = t.first;
    mpIlk = monthPicker($('#mp-ilk'), { value: t ? t.first : NOW, minYM, maxYM: addM(NOW, 24) });
    mpIlk.onchange(updateTaksitPreview);
    if (t) {
      fT.ad.value = t.ad;
      fT.kart.value = t.kart || '';
      fT.tur.value = 'toplam';
      fT.tutar.value = fmtInput(t.total);
      fT.sayi.value = t.count;
      fT.gun.value = t.gun || '';
    }
    updateTutarLabel();
    updateTaksitPreview();
    $('#dlg-taksit').showModal();
  }
  function updateTutarLabel() {
    $('#lbl-tutar').textContent = fT.tur.value === 'aylik' ? 'Aylık taksit' : 'Toplam fiyat';
  }
  function updateTaksitPreview() {
    const amt = parseNum(fT.tutar.value);
    const n = parseInt(fT.sayi.value, 10);
    const p = $('#taksit-preview');
    if (!(amt > 0) || !(n >= 1 && n <= 60) || !mpIlk) { p.textContent = ''; return; }
    const total = fT.tur.value === 'aylik' ? amt * n : amt;
    p.textContent = `${n} × ${tl(total / n)} = ${tl(total)}. Son taksit ${ymLong(addM(mpIlk.get(), n - 1))}.`;
  }
  fT.addEventListener('input', (e) => { if (e.target.name === 'tur') updateTutarLabel(); updateTaksitPreview(); });
  fT.addEventListener('change', (e) => { if (e.target.name === 'tur') updateTutarLabel(); updateTaksitPreview(); });
  fT.addEventListener('submit', (e) => {
    e.preventDefault();
    const err = (m) => { $('#taksit-error').textContent = m; };
    const ad = fT.ad.value.trim();
    const amt = parseNum(fT.tutar.value);
    const n = parseInt(fT.sayi.value, 10);
    if (!ad) return err('Ne aldığını yaz, örneğin "telefon".');
    if (!(amt > 0)) return err('Tutarı rakamla yaz, örneğin 24.000.');
    if (!(n >= 1 && n <= 60)) return err('Taksit sayısı 1 ile 60 arasında olmalı.');
    const gunRaw = fT.gun.value.trim();
    const gun = parseInt(gunRaw, 10);
    if (gunRaw && !(gun >= 1 && gun <= 31)) return err('Ödeme günü 1 ile 31 arasında bir sayı olmalı.');
    const rec = {
      id: editingTaksit ? editingTaksit.id : uid(),
      ad, kart: fT.kart.value.trim(),
      total: round2(fT.tur.value === 'aylik' ? amt * n : amt),
      count: n, first: mpIlk.get(),
    };
    if (gun) rec.gun = gun;
    if (editingTaksit) state.taksitler = state.taksitler.map((x) => (x.id === rec.id ? rec : x));
    else state.taksitler.push(rec);
    save();
    $('#dlg-taksit').close();
    renderAll(); // taksitler bütçe hesabını da etkiler
  });
  $('#btn-taksit-sil').addEventListener('click', () => {
    if (!editingTaksit) return;
    const gone = editingTaksit, at = state.taksitler.findIndex((x) => x.id === gone.id);
    state.taksitler = state.taksitler.filter((x) => x.id !== gone.id);
    save();
    $('#dlg-taksit').close();
    renderAll(); // taksitler bütçe hesabını da etkiler
    buzz();
    toast(`"${gone.ad}" silindi.`, () => { state.taksitler.splice(at, 0, gone); save(); renderAll(); });
  });
  $('#btn-add-taksit').addEventListener('click', () => openTaksit(null));

  // =================================================================
  // ENFLASYONUN
  // =================================================================
  // Bir kalemin değişimi: en son fiyat ile, ondan yaklaşık 12 ay önceki (en az 3 ay önceki) fiyat karşılaştırılır.
  function itemChange(k) {
    const ps = [...(k.fiyatlar || [])].sort((a, b) => a.ay.localeCompare(b.ay));
    if (ps.length < 2) return null;
    const last = ps[ps.length - 1];
    const target = addM(last.ay, -12);
    let ref = null, best = Infinity;
    for (const p of ps.slice(0, -1)) {
      if (diffM(p.ay, last.ay) < 3 || !(p.fiyat > 0)) continue;
      const d = Math.abs(diffM(p.ay, target));
      if (d < best) { best = d; ref = p; }
    }
    if (!ref) return null;
    const span = diffM(ref.ay, last.ay);
    const change = last.fiyat / ref.fiyat - 1;
    const annual = Math.pow(1 + change, 12 / span) - 1;
    return { change, span, annual, from: ref, to: last };
  }

  function renderEnf() {
    const items = state.sepet;
    const changes = items.map((k) => ({ k, c: itemChange(k) }));
    const usable = changes.filter((x) => x.c);
    const tufeYoy = yoy(LAST);
    const sum = $('#enf-summary');
    const cmp = $('#enf-compare');
    sum.textContent = '';
    cmp.hidden = true;

    if (!items.length) {
      sum.textContent = 'Kendi alışveriş sepetini kur: kira, market, benzin gibi kalemlerin bugünkü ve bir yıl önceki fiyatlarını yaz. Fiyatların senin için ne kadar arttığını resmi enflasyonla karşılaştır.';
    } else if (!usable.length) {
      sum.textContent = 'Karşılaştırma yapabilmek için kalemlerine en az 3 ay önceki bir fiyat ekle.';
    } else {
      const wsum = usable.reduce((s, x) => s + (x.k.aylik > 0 ? x.k.aylik : 1), 0);
      const mine = usable.reduce((s, x) => s + (x.k.aylik > 0 ? x.k.aylik : 1) * x.c.annual, 0) / wsum;
      const diff = (mine - tufeYoy) * 100;
      const pts = Math.abs(diff).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
      sum.append(
        'Senin sepetin yılda ', h('strong', { class: mine > tufeYoy ? 'loss' : 'gain' }, pct(mine)), ' pahalanıyor. ',
        `Resmi enflasyon (TÜFE) ${ymLong(LAST)} itibarıyla yıllık `, h('strong', {}, pct(tufeYoy)), '. ',
        Math.abs(diff) < 0.5 ? 'İkisi neredeyse aynı.'
          : diff > 0 ? `Fiyatlar senin için resmi rakamdan ${pts} puan daha hızlı artıyor.`
            : `Fiyatlar senin için resmi rakamdan ${pts} puan daha yavaş artıyor.`
      );
      if (usable.length < items.length) sum.append(' ', h('span', { class: 'muted' }, `(${items.length - usable.length} kalem hesaba katılmadı, onlar için daha eski bir fiyat gerekiyor.)`));
      const scale = Math.max(mine, tufeYoy, 0.0001);
      cmp.textContent = '';
      cmp.append(
        h('div', { class: 'cmp-row' },
          h('div', { class: 'cmp-label' }, h('span', {}, 'Senin sepetin'), h('b', {}, pct(mine))),
          h('div', { class: 'cmp-track' }, h('div', { class: 'cmp-fill mine' + (mine <= tufeYoy ? ' lower' : ''), style: `width:${Math.max(0, mine / scale) * 100}%` }))),
        h('div', { class: 'cmp-row' },
          h('div', { class: 'cmp-label' }, h('span', {}, 'Resmi enflasyon (TÜFE)'), h('b', {}, pct(tufeYoy))),
          h('div', { class: 'cmp-track' }, h('div', { class: 'cmp-fill', style: `width:${(tufeYoy / scale) * 100}%` })))
      );
      cmp.hidden = false;
    }

    const ul = $('#sepet-list');
    ul.textContent = '';
    $('#sepet-empty')?.remove();
    if (!items.length) {
      ul.after(h('p', { class: 'empty', id: 'sepet-empty' }, 'Sepetin boş. Örneğin "Kira" ile başla: bugünkü kiranı ve bir yıl önceki kiranı yaz.'));
    }
    changes.forEach(({ k, c }) => {
      ul.append(h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => openKalem(k) },
        h('span', { class: 'dot', style: `background:${c ? (c.change > 0 ? 'var(--red)' : 'var(--teal)') : 'var(--rule)'}` }),
        h('span', { class: 'title' }, k.ad),
        c ? h('span', { class: 'amount ' + (c.change > 0 ? 'up' : 'down') }, pct(c.change, true))
          : h('span', { class: 'amount muted' }, 'fiyat ekle'),
        h('span', { class: 'sub' }, k.aylik > 0 ? `ayda yaklaşık ${tl(k.aylik)}` : 'aylık harcama yazılmadı'),
        h('span', { class: 'amount-sub' }, c ? (c.span === 12 ? '12 ayda' : `${c.span} ayda, yıllık ${pct(c.annual)}`) : 'en az 3 ay önceki fiyat')
      )));
    });
  }

  // ---- Kalem formu ----
  let editingKalem = null;
  let priceRows = [];
  const fK = $('#form-kalem');

  function addPriceRow(ym, price, placeholder) {
    const li = h('li');
    const mpEl = h('div', { class: 'mp' });
    const mp = monthPicker(mpEl, { value: ym, minYM: '2010-01', maxYM: NOW });
    const inp = h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: placeholder || 'Fiyat (TL)', 'aria-label': 'Fiyat (TL)' });
    if (price != null) inp.value = fmtInput(price);
    const del = h('button', {
      type: 'button', class: 'del', 'aria-label': 'Bu fiyatı kaldır',
      onclick: () => { li.remove(); priceRows = priceRows.filter((r) => r.li !== li); },
    }, '×');
    li.append(mpEl, inp, del);
    $('#price-rows').append(li);
    priceRows.push({ li, mp, inp });
  }

  function openKalem(k) {
    editingKalem = k || null;
    fK.reset();
    $('#price-rows').textContent = '';
    priceRows = [];
    $('#kalem-error').textContent = '';
    $('#dlg-kalem-title').textContent = k ? 'Kalemi düzenle' : 'Kalem ekle';
    $('#btn-kalem-sil').hidden = !k;
    if (k) {
      fK.ad.value = k.ad;
      fK.aylik.value = k.aylik > 0 ? fmtInput(k.aylik) : '';
      [...k.fiyatlar].sort((a, b) => b.ay.localeCompare(a.ay)).forEach((p) => addPriceRow(p.ay, p.fiyat));
    } else {
      addPriceRow(NOW, null, 'Bugünkü fiyat');
      addPriceRow(addM(NOW, -12), null, 'Bir yıl önceki fiyat');
    }
    $('#dlg-kalem').showModal();
  }
  $('#btn-add-price').addEventListener('click', () => {
    const months = priceRows.map((r) => r.mp.get()).sort();
    addPriceRow(months.length ? addM(months[0], -6) : NOW);
  });
  fK.addEventListener('submit', (e) => {
    e.preventDefault();
    const err = (m) => { $('#kalem-error').textContent = m; };
    const ad = fK.ad.value.trim();
    if (!ad) return err('Kalemin adını yaz, örneğin "kira".');
    let ay = null;
    if (fK.aylik.value.trim()) {
      ay = parseNum(fK.aylik.value);
      if (!(ay >= 0)) return err('Aylık harcamayı rakamla yaz, örneğin 2.500.');
    }
    const byMonth = new Map();
    for (const r of priceRows) {
      const raw = r.inp.value.trim();
      if (!raw) continue;
      const v = parseNum(raw);
      if (!(v > 0)) return err('Fiyatları rakamla yaz, örneğin 42,50.');
      byMonth.set(r.mp.get(), round2(v));
    }
    if (!byMonth.size) return err('En az bir fiyat yaz.');
    const rec = {
      id: editingKalem ? editingKalem.id : uid(),
      ad, aylik: ay != null ? round2(ay) : null,
      fiyatlar: [...byMonth].map(([a, f]) => ({ ay: a, fiyat: f })),
    };
    if (editingKalem) state.sepet = state.sepet.map((x) => (x.id === rec.id ? rec : x));
    else state.sepet.push(rec);
    save();
    $('#dlg-kalem').close();
    renderEnf();
  });
  $('#btn-kalem-sil').addEventListener('click', () => {
    if (!editingKalem) return;
    const gone = editingKalem, at = state.sepet.findIndex((x) => x.id === gone.id);
    state.sepet = state.sepet.filter((x) => x.id !== gone.id);
    save();
    $('#dlg-kalem').close();
    renderEnf();
    buzz();
    toast(`"${gone.ad}" sepetten çıkarıldı.`, () => { state.sepet.splice(at, 0, gone); save(); renderEnf(); });
  });
  $('#btn-add-kalem').addEventListener('click', () => openKalem(null));

  // =================================================================
  // ERİDİ Mİ?
  // =================================================================
  const fP = $('#form-para');
  const fM = $('#form-maas');
  const mpPara = monthPicker($('#mp-para'), { value: addM(LAST, -60), minYM: FIRST, maxYM: LAST });
  const mpA = monthPicker($('#mp-maas-a'), { value: addM(LAST, -12), minYM: FIRST, maxYM: NOW });
  const mpB = monthPicker($('#mp-maas-b'), { value: NOW, minYM: FIRST, maxYM: NOW });
  let erimeMode = 'para';

  function renderErime() {
    const out = $('#erime-result');
    out.textContent = '';
    if (erimeMode === 'para') {
      const amt = parseNum(fP.tutar.value);
      const a = mpPara.get();
      if (!(amt > 0)) { out.append(h('p', { class: 'note' }, 'Bir tutar yaz, örneğin 10.000.')); return; }
      if (a === LAST) { out.append(h('p', { class: 'note' }, `Daha eski bir tarih seç. En güncel enflasyon verisi ${ymLong(LAST)} ayına ait.`)); return; }
      const ratio = idx(LAST) / idx(a);
      const now = amt * ratio;
      const keep = 1 / ratio;
      out.append(
        h('p', { class: 'big' }, `${tl(amt)} → ${tl(now)}`),
        h('p', {}, `${ymLong(a)} tarihindeki ${tl(amt)}, ${ymLong(LAST)} fiyatlarıyla `, h('strong', {}, tl(now)), ' ediyor.'),
        h('p', {}, 'Bu para o günden beri hiç artmadıysa alım gücünün ', h('strong', { class: 'loss' }, pct(1 - keep)), ' kadarı eridi.'),
        h('div', { class: 'melt', 'aria-hidden': 'true' },
          h('div', { class: 'melt-track' }, h('div', { class: 'melt-keep', style: `width:${keep * 100}%` })),
          h('div', { class: 'melt-legend' }, h('span', {}, 'Kalan alım gücü ' + pct(keep)), h('span', {}, 'Eriyen ' + pct(1 - keep))))
      );
    } else {
      const eski = parseNum(fM.eski.value);
      const yeni = parseNum(fM.yeni.value);
      const a = mpA.get();
      let b = mpB.get();
      if (!(eski > 0) || !(yeni > 0)) { out.append(h('p', { class: 'note' }, 'Eski ve yeni maaşını yaz. Zammının enflasyonu karşılayıp karşılamadığını gösterelim.')); return; }
      if (diffM(a, b) <= 0) { out.append(h('p', { class: 'error' }, 'Yeni maaşın tarihi, eski maaşın tarihinden sonra olmalı.')); return; }
      let clamped = false;
      if (b > LAST) { b = LAST; clamped = true; }
      if (a > LAST || diffM(a, b) <= 0) { out.append(h('p', { class: 'note' }, `Bu dönem için enflasyon verisi henüz yayımlanmadı. Son veri ${ymLong(LAST)}.`)); return; }
      const prices = idx(b) / idx(a) - 1;
      const nominal = yeni / eski - 1;
      const real = (1 + nominal) / (1 + prices) - 1;
      const needed = eski * (1 + prices);
      out.append(
        h('p', { class: 'big ' + (real < 0 ? 'loss' : 'gain') }, real < 0 ? `Alım gücün ${pct(-real)} düştü.` : `Alım gücün ${pct(real)} arttı.`),
        h('p', {}, `Maaşın ${pct(Math.abs(nominal))} ${nominal >= 0 ? 'arttı' : 'azaldı'}, aynı dönemde fiyatlar ${pct(prices)} arttı.`),
        h('p', {}, 'Fiyatlar kadar artsaydı maaşın ', h('strong', {}, tl(needed)), ' olurdu.'),
        clamped ? h('p', { class: 'note' }, `Enflasyon verisi ${ymLong(LAST)} ayına kadar yayımlandı, hesap o aya göre yapıldı.`) : ''
      );
    }
  }
  fP.addEventListener('input', renderErime);
  fM.addEventListener('input', renderErime);
  mpPara.onchange(renderErime);
  mpA.onchange(renderErime);
  mpB.onchange(renderErime);
  for (const f of [fP, fM]) f.addEventListener('submit', (e) => e.preventDefault());
  for (const [id, mode] of [['#tab-para', 'para'], ['#tab-maas', 'maas']]) {
    $(id).addEventListener('click', () => {
      erimeMode = mode;
      $('#tab-para').setAttribute('aria-selected', String(mode === 'para'));
      $('#tab-maas').setAttribute('aria-selected', String(mode === 'maas'));
      fP.hidden = mode !== 'para';
      fM.hidden = mode !== 'maas';
      renderErime();
    });
  }
  const dataNote = `Resmi enflasyon verisi: ${T.kaynak}. Son veri ${ymLong(LAST)}.`;
  $('#tufe-note').textContent = dataNote;
  $('#about-data').textContent = dataNote + ' Uygulama sürümü 0.4.';

  // =================================================================
  // HARCAMALAR (günlük masraf)
  // =================================================================
  let hm = NOW; // listede görüntülenen ay
  const fH = $('#form-hizli');
  const fE = $('#form-harcama');
  const fB = $('#form-butce');
  let editingHarcama = null;
  const katRenk = (k) => KAT_RENK[k] || '#9aa7a2';
  const monthOfDate = (ds) => ds.slice(0, 7);
  const sumBy = (arr) => arr.reduce((s, x) => s + x.tutar, 0);
  const pctInt = (x) => '%' + Math.round(x * 100);
  const radioVal = (form, name) => { const r = form.querySelector(`input[name="${name}"]:checked`); return r ? r.value : null; };

  function buildChips(el, name, selected) {
    el.textContent = '';
    for (const [k, c] of KATEGORI) {
      el.append(h('label', { class: 'chip', style: `--c:${c}` },
        h('input', { type: 'radio', name, value: k, checked: k === selected }),
        h('span', {}, k)));
    }
  }

  function renderHarcama() {
    const all = state.harcamalar;
    const today = sumBy(all.filter((x) => x.tarih === TODAY));
    const month = sumBy(all.filter((x) => monthOfDate(x.tarih) === NOW));
    const taksitNow = state.taksitler.reduce((s, t) => s + payIn(t, NOW), 0);

    // Özet kartı: her zaman bugünü ve bu ayı anlatır
    $('#hero-today').textContent = tl(today);
    const mLine = $('#hero-month');
    mLine.textContent = '';
    if (!all.length) mLine.textContent = 'Harcama eklemek için sağ alttaki düğmeye dokun.';
    else mLine.append(`${ayAdi(NOW)} ayında toplam `, h('strong', {}, tl(month)));
    const tLine = $('#hero-taksit');
    tLine.textContent = '';
    tLine.hidden = !(taksitNow > 0);
    if (taksitNow > 0) tLine.append('Ayrıca bu ay ', h('strong', {}, tl(taksitNow)), ' taksit ödüyorsun');
    $('#hero-budget').hidden = !state.butce;
    if (state.butce) {
      const used = month + (state.butce.taksitDahil ? taksitNow : 0);
      const left = state.butce.tutar - used;
      const daysLeft = daysInMonth(NOW) - Number(TODAY.slice(8, 10)) + 1;
      const fill = $('#budget-fill');
      fill.style.width = Math.min(100, (used / state.butce.tutar) * 100) + '%';
      fill.classList.toggle('over', left < 0);
      const bt = $('#budget-text');
      bt.textContent = '';
      if (left >= 0) bt.append('Bütçenden ', h('strong', { class: 'gain' }, tl(left)), ` kaldı, kalan ${daysLeft} günün her birine `, h('strong', {}, tl(left / daysLeft)), ' düşüyor.');
      else bt.append('Bu ayki bütçeni ', h('strong', { class: 'loss' }, tl(-left)), ' aştın.');
    }
    $('#btn-butce').textContent = state.butce ? `Aylık bütçe ${tl(state.butce.tutar)}. Değiştir` : 'Aylık bütçe belirle';

    // Seçili ay
    $('#hm-title').textContent = ymLong(hm);
    $('#hm-next').disabled = hm >= NOW;
    const items = all.filter((x) => monthOfDate(x.tarih) === hm);
    const total = sumBy(items);
    const daysCounted = hm === NOW ? Number(TODAY.slice(8, 10)) : daysInMonth(hm);
    $('#hm-stats').textContent = items.length
      ? `Toplam ${tl(total)}, günde ortalama ${tl(total / daysCounted)}`
      : 'Bu ayda harcama yok.';

    // Kategori dağılımı
    const cats = $('#harcama-cats');
    cats.textContent = '';
    const byCat = new Map();
    for (const x of items) byCat.set(x.kategori, (byCat.get(x.kategori) || 0) + x.tutar);
    const sorted = [...byCat].sort((a, b) => b[1] - a[1]);
    cats.hidden = !sorted.length;
    const top = sorted.length ? sorted[0][1] : 1;
    for (const [k, v] of sorted) {
      cats.append(h('div', { class: 'cat-row' },
        h('span', { class: 'cat-name' }, h('span', { class: 'dot', style: `background:${katRenk(k)}` }), k),
        h('span', {}, h('b', {}, tl(v)), ' ', h('span', { class: 'muted' }, pctInt(v / total))),
        h('div', { class: 'cmp-track' }, h('div', { class: 'cmp-fill', style: `width:${(v / top) * 100}%;background:${katRenk(k)}` }))));
    }

    // Gün gün liste
    const days = $('#harcama-days');
    days.textContent = '';
    const byDay = new Map();
    for (const x of items) { if (!byDay.has(x.tarih)) byDay.set(x.tarih, []); byDay.get(x.tarih).push(x); }
    [...byDay.keys()].sort().reverse().forEach((d) => {
      const list = byDay.get(d);
      days.append(h('div', { class: 'day' },
        h('div', { class: 'day-head' }, h('span', {}, dayLabel(d)), h('span', {}, tl(sumBy(list)))),
        h('ul', { class: 'ledger' }, [...list].reverse().map((x) => h('li', {},
          h('button', { type: 'button', class: 'row', onclick: () => openHarcama(x) },
            h('span', { class: 'dot', style: `background:${katRenk(x.kategori)}` }),
            h('span', { class: 'title' }, x.not || x.kategori),
            h('span', { class: 'amount' }, tl(x.tutar)),
            x.not ? h('span', { class: 'sub' }, x.kategori) : null))))));
    });
  }

  // ---- Hızlı ekleme (alttan açılan sayfa) ----
  function openHizli() {
    $('#hizli-error').textContent = '';
    fH.tutar.value = '';
    fH.not.value = '';
    fH.tarih.value = TODAY;
    fH.tarih.max = TODAY;
    buildChips($('#hizli-kategori'), 'kat', state.sonKategori);
    $('#dlg-hizli').showModal();
    fH.tutar.focus();
  }
  fH.addEventListener('submit', (e) => {
    e.preventDefault();
    const err = $('#hizli-error');
    err.textContent = '';
    const v = parseNum(fH.tutar.value);
    if (!(v > 0)) { err.textContent = 'Tutarı rakamla yaz, örneğin 185,50.'; fH.tutar.focus(); return; }
    const tarih = fH.tarih.value && fH.tarih.value <= TODAY ? fH.tarih.value : TODAY;
    const kategori = radioVal(fH, 'kat') || 'Diğer';
    const rec = { id: uid(), tutar: round2(v), kategori, not: fH.not.value.trim(), tarih };
    state.harcamalar.push(rec);
    state.sonKategori = kategori;
    save();
    hm = monthOfDate(tarih);
    $('#dlg-hizli').close();
    renderHarcama();
    buzz();
    toast(`${tl(rec.tutar)} tutarında ${kategori.toLocaleLowerCase('tr-TR')} harcaması eklendi.`, () => {
      state.harcamalar = state.harcamalar.filter((y) => y.id !== rec.id);
      save();
      renderHarcama();
    });
  });

  // ---- Düzenleme ----
  function openHarcama(x) {
    editingHarcama = x;
    $('#harcama-error').textContent = '';
    fE.tutar.value = fmtInput(x.tutar);
    buildChips($('#edit-kategori'), 'ekat', x.kategori);
    fE.not.value = x.not || '';
    fE.tarih.value = x.tarih;
    fE.tarih.max = TODAY;
    $('#dlg-harcama').showModal();
  }
  fE.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = parseNum(fE.tutar.value);
    if (!(v > 0)) { $('#harcama-error').textContent = 'Tutarı rakamla yaz, örneğin 185,50.'; return; }
    const tarih = fE.tarih.value && fE.tarih.value <= TODAY ? fE.tarih.value : editingHarcama.tarih;
    const rec = { ...editingHarcama, tutar: round2(v), kategori: radioVal(fE, 'ekat') || editingHarcama.kategori, not: fE.not.value.trim(), tarih };
    state.harcamalar = state.harcamalar.map((y) => (y.id === rec.id ? rec : y));
    save();
    $('#dlg-harcama').close();
    renderHarcama();
  });
  $('#btn-harcama-sil').addEventListener('click', () => {
    if (!editingHarcama) return;
    const gone = editingHarcama;
    state.harcamalar = state.harcamalar.filter((y) => y.id !== gone.id);
    save();
    $('#dlg-harcama').close();
    renderHarcama();
    buzz();
    toast(`${tl(gone.tutar)} tutarındaki harcama silindi.`, () => { state.harcamalar.push(gone); save(); renderHarcama(); });
  });

  // ---- Ay gezinme ----
  $('#hm-prev').addEventListener('click', () => { hm = addM(hm, -1); renderHarcama(); });
  $('#hm-next').addEventListener('click', () => { if (hm < NOW) { hm = addM(hm, 1); renderHarcama(); } });

  // ---- Aylık bütçe ----
  $('#btn-butce').addEventListener('click', () => {
    $('#butce-error').textContent = '';
    fB.butce.value = state.butce ? fmtInput(state.butce.tutar) : '';
    fB.taksitDahil.checked = state.butce ? state.butce.taksitDahil : true;
    $('#btn-butce-sil').hidden = !state.butce;
    $('#dlg-butce').showModal();
  });
  fB.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = parseNum(fB.butce.value);
    if (!(v > 0)) { $('#butce-error').textContent = 'Bütçeyi rakamla yaz, örneğin 25.000.'; return; }
    state.butce = { tutar: round2(v), taksitDahil: fB.taksitDahil.checked };
    save();
    $('#dlg-butce').close();
    renderHarcama();
  });
  $('#btn-butce-sil').addEventListener('click', () => {
    state.butce = null;
    save();
    $('#dlg-butce').close();
    renderHarcama();
  });

  // =================================================================
  // Sekmeler, pencereler, yedek
  // =================================================================
  const tabs = document.querySelectorAll('.tab');
  const BAR = { 'view-harcama': 'Harcamalar', 'view-taksit': 'Taksitler', 'view-enf': 'Enflasyonum', 'view-erime': 'Eridi mi?' };
  const FAB = {
    'view-harcama': ['Harcama ekle', openHizli],
    'view-taksit': ['Taksit ekle', () => openTaksit(null)],
    'view-enf': ['Kalem ekle', () => openKalem(null)],
  };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scrollMem = {};
  let currentView = null;
  function showView(id) {
    // Açık sekmeye yeniden dokununca en başa döner (telefon uygulamalarındaki gibi)
    if (id === currentView) { window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); return; }
    if (currentView) scrollMem[currentView] = window.scrollY;
    currentView = id;
    document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== id; v.classList.remove('enter'); });
    const view = document.getElementById(id);
    void view.offsetWidth; // animasyonu yeniden başlat
    view.classList.add('enter');
    tabs.forEach((t) => (t.dataset.view === id ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
    $('#bar-title').textContent = BAR[id] || 'Cep Defteri';
    const f = FAB[id];
    $('#fab').hidden = !f;
    if (f) $('#fab-text').textContent = f[0];
    hideToast();
    window.scrollTo(0, scrollMem[id] || 0);
    try { sessionStorage.setItem('cepdefteri.view', id); } catch (e) { /* önemsiz */ }
  }
  tabs.forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
  $('#fab').addEventListener('click', () => { const f = FAB[currentView]; if (f) f[1](); });

  // Kaydırınca üst çubuğun altına ince çizgi
  const topBar = $('#top');
  const onScroll = () => topBar.classList.toggle('scrolled', window.scrollY > 2);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  document.querySelectorAll('dialog').forEach((d) => {
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
    d.addEventListener('close', () => { d.style.transform = ''; });
    // Alttan açılan sayfayı tutamağından aşağı çekince kapanır
    let y0 = null, dy = 0;
    d.addEventListener('touchstart', (e) => {
      const r = d.getBoundingClientRect();
      if (e.touches.length !== 1 || d.scrollTop > 0 || e.touches[0].clientY - r.top > 64) return;
      y0 = e.touches[0].clientY; dy = 0; d.style.transition = 'none';
    }, { passive: true });
    d.addEventListener('touchmove', (e) => {
      if (y0 == null) return;
      dy = Math.max(0, e.touches[0].clientY - y0);
      d.style.transform = `translateY(${dy}px)`;
    }, { passive: true });
    d.addEventListener('touchend', () => {
      if (y0 == null) return;
      y0 = null;
      d.style.transition = 'transform .2s ease';
      if (dy > 90) d.close();
      d.style.transform = '';
    });
  });

  $('#btn-settings').addEventListener('click', () => { $('#settings-msg').textContent = ''; $('#dlg-settings').showModal(); });
  $('#btn-export').addEventListener('click', async () => {
    const data = JSON.stringify({ ...state, disaAktarim: new Date().toISOString() }, null, 2);
    const name = `cep-defteri-yedek-${new Date().toISOString().slice(0, 10)}.json`;
    if (IS_NATIVE && Filesystem && Share) {
      try {
        const w = await Filesystem.writeFile({ path: name, data, directory: 'CACHE', encoding: 'utf8' });
        await Share.share({ title: 'Cep Defteri yedeği', files: [w.uri] });
        $('#settings-msg').textContent = 'Yedeği kaydetmek istediğin yeri seç: Dosyalar, Drive ya da e-posta.';
      } catch (e) {
        if (!/cancel/i.test(String(e && e.message))) $('#settings-msg').textContent = 'Yedek oluşturulamadı. Bir daha dene.';
      }
      return;
    }
    const file = new File([data], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Cep Defteri yedeği' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = h('a', { href: URL.createObjectURL(file), download: name });
    document.body.append(a); a.click(); a.remove();
    $('#settings-msg').textContent = 'Yedek indirildi. Dosyayı güvenli bir yerde sakla.';
  });
  $('#file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const s = JSON.parse(await file.text());
      if (!s || s.v !== 1 || !Array.isArray(s.taksitler) || !Array.isArray(s.sepet)) throw new Error('biçim');
      if (!(await askConfirm('Yedek yüklensin mi?', 'Bu telefondaki veriler silinip yerine yedektekiler yüklenecek.', 'Yedeği yükle'))) return;
      state = normalize({ ...s, ipucuKapali: state.ipucuKapali });
      save();
      renderAll();
      $('#settings-msg').textContent = `Yedek yüklendi: ${state.harcamalar.length} harcama, ${state.taksitler.length} taksit, ${state.sepet.length} sepet kalemi.`;
    } catch (err) {
      $('#settings-msg').textContent = 'Bu dosya bir Cep Defteri yedeği değil. "Yedeği indir" ile oluşturulan dosyayı seç.';
    }
  });
  $('#btn-wipe').addEventListener('click', async () => {
    if (!(await askConfirm('Tüm veriler silinsin mi?', 'Harcamaların, taksitlerin, sepetin ve bütçen bu telefondan silinecek. Bu işlem geri alınamaz.', 'Hepsini sil'))) return;
    state = normalize({ ipucuKapali: state.ipucuKapali });
    save();
    renderAll();
    $('#settings-msg').textContent = 'Tüm veriler silindi.';
  });

  // ---------- Ana ekrana ekleme ipucu ----------
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = IS_NATIVE || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const coarse = window.matchMedia('(pointer: coarse)').matches; // dokunmatik ekran
  let deferredPrompt = null;

  function renderWelcome() {
    const box = $('#welcome-steps');
    box.textContent = '';
    $('#welcome-install').hidden = !deferredPrompt;
    if (deferredPrompt) {
      box.append(h('p', {}, 'Tek dokunuşla telefonuna yükle. Ana ekrandaki simgesinden açılır, internet olmadan da çalışır.'));
      return;
    }
    const steps = isIOS
      ? ['Tarayıcının Paylaş düğmesine dokun. Göremiyorsan önce ••• düğmesine dokun.', '“Ana Ekrana Ekle”yi seç.', 'Ana ekrandaki Cep Defteri simgesinden aç.']
      : ['Tarayıcının ⋮ menüsüne dokun.', '“Uygulamayı yükle” ya da “Ana ekrana ekle”yi seç.', 'Ana ekrandaki Cep Defteri simgesinden aç.'];
    box.append(h('p', { class: 'how' }, 'Uygulama gibi kullanmak için'), h('ol', {}, steps.map((x) => h('li', {}, x))));
  }
  function showWelcome() {
    renderWelcome();
    $('#welcome').hidden = false;
    document.body.classList.add('locked');
  }
  function hideWelcome() {
    $('#welcome').hidden = true;
    document.body.classList.remove('locked');
  }
  $('#welcome-skip').addEventListener('click', () => { hideWelcome(); state.ipucuKapali = true; save(); });
  $('#welcome-install').addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice.catch(() => null);
    deferredPrompt = null;
    if (choice && choice.outcome === 'accepted') hideWelcome(); else renderWelcome();
  });
  $('#btn-show-welcome').hidden = standalone;
  if (IS_NATIVE) $('#btn-export').textContent = 'Yedeği kaydet ya da paylaş';
  $('#btn-show-welcome').addEventListener('click', () => { $('#dlg-settings').close(); showWelcome(); });
  if (!standalone && coarse && !state.ipucuKapali) showWelcome();

  // Bilgisayarda küçük bir ipucu şeridi yeter
  function showHint(text, canInstall) {
    if (state.ipucuKapali || standalone || coarse) return;
    $('#install-text').textContent = text;
    $('#btn-install').hidden = !canInstall;
    $('#install-hint').hidden = false;
  }
  $('#btn-hint-close').addEventListener('click', () => { $('#install-hint').hidden = true; state.ipucuKapali = true; save(); });
  $('#btn-install').addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => {});
    deferredPrompt = null;
    $('#install-hint').hidden = true;
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (!$('#welcome').hidden) renderWelcome();
    showHint('Cep Defteri’ni bilgisayarına uygulama olarak yükle; internet olmadan da açılır.', true);
  });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; hideWelcome(); });

  if (!IS_NATIVE && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // =================================================================
  // HATIRLATMALAR (yalnızca telefon uygulamasında)
  // =================================================================
  function queueReminderSync() {
    if (!LN) return;
    clearTimeout(reminderTimer);
    reminderTimer = setTimeout(() => { syncReminders().catch(() => {}); }, 400);
  }
  // Önümüzdeki aylarda ödeme günü yazılı taksitler için, ödemeden bir gün önce saat 10.00'da.
  function taksitReminders() {
    const byDate = new Map();
    const now = Date.now();
    for (let i = 0; i < 13; i++) {
      const ym = addM(NOW, i);
      for (const t of state.taksitler) {
        if (!t.gun) continue;
        const amt = payIn(t, ym);
        if (!(amt > 0)) continue;
        const [y, m] = ymParts(ym);
        const day = Math.min(t.gun, daysInMonth(ym));
        const at = new Date(y, m - 1, day - 1, 10, 0, 0);
        if (at.getTime() <= now) continue;
        const k = at.getTime();
        if (!byDate.has(k)) byDate.set(k, []);
        byDate.get(k).push({ t, amt });
      }
    }
    return [...byDate.entries()].sort((a, b) => a[0] - b[0]).slice(0, 60).map(([k, list], i) => {
      const total = list.reduce((s, x) => s + x.amt, 0);
      const body = list.length === 1
        ? `${list[0].t.ad} taksiti: ${tl(list[0].amt)}${list[0].t.kart ? ` (${list[0].t.kart})` : ''}`
        : `${list.length} taksit ödemen var, toplam ${tl(total)}: ${list.map((x) => x.t.ad).join(', ')}`;
      return { id: 1000 + i, title: 'Yarın taksit günü', body, schedule: { at: new Date(k), allowWhileIdle: true } };
    });
  }
  async function syncReminders() {
    if (!LN) return;
    const perm = await LN.checkPermissions();
    const pending = await LN.getPending();
    if (pending.notifications.length) await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    if (perm.display !== 'granted') return;
    const list = [];
    if (state.hatirlat.gunluk) {
      list.push({ id: 1, title: 'Bugünün harcamaları', body: 'Bugün yaptığın harcamaları yazmayı unutma.', schedule: { on: { hour: 21, minute: 0 }, allowWhileIdle: true } });
    }
    if (state.hatirlat.taksit) list.push(...taksitReminders());
    if (list.length) await LN.schedule({ notifications: list });
  }
  async function ensureNotifyPermission() {
    let p = await LN.checkPermissions();
    if (p.display !== 'granted' && p.display !== 'denied') p = await LN.requestPermissions();
    return p.display === 'granted';
  }
  function renderReminderBox() {
    $('#hat-taksit').checked = state.hatirlat.taksit;
    $('#hat-gunluk').checked = state.hatirlat.gunluk;
    const noDay = state.hatirlat.taksit && state.taksitler.length && !state.taksitler.some((t) => t.gun);
    $('#hat-msg').textContent = noDay ? 'Hatırlatma için taksitlerine "Ayın kaçında ödüyorsun?" bilgisini ekle.' : '';
  }
  if (LN) {
    $('#hatirlat-box').hidden = false;
    $('#fld-gun').hidden = false;
    for (const [id, key] of [['#hat-taksit', 'taksit'], ['#hat-gunluk', 'gunluk']]) {
      $(id).addEventListener('change', async (e) => {
        const on = e.target.checked;
        if (on && !(await ensureNotifyPermission())) {
          e.target.checked = false;
          $('#hat-msg').textContent = 'Bildirim izni verilmedi. Telefonun ayarlarında Cep Defteri’nin bildirimlerini açabilirsin.';
          return;
        }
        state.hatirlat[key] = on;
        save();
        renderReminderBox();
        if (on) toast(key === 'taksit' ? 'Taksit hatırlatmaları açıldı.' : 'Akşam hatırlatması açıldı.');
      });
    }
    $('#btn-settings').addEventListener('click', renderReminderBox);
    queueReminderSync();
  }

  // Android geri tuşu: önce açık pencereyi kapatır, sonra ana sekmeye döner, en son uygulamayı arka plana alır.
  if (AppPlugin) {
    AppPlugin.addListener('backButton', () => {
      const open = [...document.querySelectorAll('dialog[open]')].pop();
      if (open) { open.close(); return; }
      if (currentView !== 'view-harcama') { showView('view-harcama'); return; }
      (AppPlugin.minimizeApp ? AppPlugin.minimizeApp() : AppPlugin.exitApp()).catch(() => AppPlugin.exitApp());
    });
  }

  // ---------- Başlat ----------
  function renderAll() { renderHarcama(); renderTaksit(); renderEnf(); renderErime(); }
  renderAll();
  let startView = 'view-harcama';
  try { startView = sessionStorage.getItem('cepdefteri.view') || startView; } catch (e) { /* önemsiz */ }
  if (document.getElementById(startView)) showView(startView);

  // Test ve hata ayıklama için
  window.__cep = { idx, yoy, LAST, FIRST, itemChange, parseNum, state: () => state, taksitReminders };
})();
