'use strict';

/* =========================================================
   GYMBRO – zapisovanie váh na strojoch vo fitku
   Všetky dáta (stroje, fotky, série) sú uložené v IndexedDB
   priamo v telefóne. Funguje aj offline.
   ========================================================= */

const IS_APP = !!window.GymbroAndroid; // beží vo vnútri Android APK
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');

const CATS = ['Hrudník', 'Chrbát', 'Nohy', 'Ramená', 'Biceps', 'Triceps', 'Brucho', 'Kardio', 'Iné'];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const todayKey = () => dayKey(Date.now());
const fmtNum = (n) => (Math.round(n * 100) / 100).toString().replace('.', ',');
const parseNum = (v) => parseFloat(String(v).replace(',', '.').trim());
const timeOf = (ts) => { const d = new Date(ts); return `${d.getHours()}:${pad(d.getMinutes())}`; };

function keyToDate(key) { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); }
function fmtDate(key, withDay = true) {
  const dt = keyToDate(key);
  const days = ['ne', 'po', 'ut', 'st', 'št', 'pi', 'so'];
  const y = dt.getFullYear() !== new Date().getFullYear() ? ` ${dt.getFullYear()}` : '';
  return `${withDay ? days[dt.getDay()] + ' ' : ''}${dt.getDate()}. ${dt.getMonth() + 1}.${y}`;
}
function daysAgo(key) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((t - keyToDate(key)) / 86400000);
}
function relDay(key) {
  const d = daysAgo(key);
  if (d <= 0) return 'dnes';
  if (d === 1) return 'včera';
  if (d < 7) return `pred ${d} dňami`;
  if (d < 14) return 'pred týždňom';
  if (d < 60) return `pred ${Math.floor(d / 7)} týždňami`;
  return fmtDate(key, false);
}
function plural(n, one, few, many) { return n === 1 ? one : n >= 2 && n <= 4 ? few : many; }

const ICON = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.7l1.3-2h5l1.3 2h1.7A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.5"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8.5 8.5"/></svg>',
  dumbbell: '<svg viewBox="0 0 24 24"><path d="M2 12h2M20 12h2M6.5 7v10M17.5 7v10M4 9v6M20 9v6M6.5 12h11"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 15V4M7 9l5-5 5 5M5 20h14"/></svg>',
};

/* ---------------- IndexedDB ---------------- */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('gymlog', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('machines')) d.createObjectStore('machines', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('sets')) {
        const s = d.createObjectStore('sets', { keyPath: 'id' });
        s.createIndex('machineId', 'machineId');
      }
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function txDone(t) { return new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); }
const DB = {
  all(store) {
    return new Promise((res, rej) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  },
  put(store, value) { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(value); return txDone(t); },
  del(store, id) { const t = db.transaction(store, 'readwrite'); t.objectStore(store).delete(id); return txDone(t); },
  putMany(store, values) { const t = db.transaction(store, 'readwrite'); const os = t.objectStore(store); values.forEach((v) => os.put(v)); return txDone(t); },
  delMany(store, ids) { const t = db.transaction(store, 'readwrite'); const os = t.objectStore(store); ids.forEach((id) => os.delete(id)); return txDone(t); },
  clear(store) { const t = db.transaction(store, 'readwrite'); t.objectStore(store).clear(); return txDone(t); },
};

/* ---------------- Stav v pamäti ---------------- */
let machines = [];
let sets = [];

async function loadAll() {
  machines = await DB.all('machines');
  sets = (await DB.all('sets')).sort((a, b) => a.ts - b.ts);
}
const setsOf = (id) => sets.filter((s) => s.machineId === id);
function sessionsOf(list) {
  const map = new Map();
  for (const s of list) {
    if (!map.has(s.date)) map.set(s.date, []);
    map.get(s.date).push(s);
  }
  return [...map.entries()].map(([date, ss]) => ({ date, sets: ss })).sort((a, b) => (a.date < b.date ? -1 : 1));
}
const topSet = (ss) => ss.reduce((b, s) => (!b || s.weight > b.weight || (s.weight === b.weight && s.reps > b.reps) ? s : b), null);

const photoCache = new Map();
function photoUrl(m) {
  if (!m || !m.photo) return null;
  const c = photoCache.get(m.id);
  if (c && c.blob === m.photo) return c.url;
  if (c) URL.revokeObjectURL(c.url);
  const url = URL.createObjectURL(m.photo);
  photoCache.set(m.id, { blob: m.photo, url });
  return url;
}
function initials(name) {
  return String(name).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
}
function thumbHtml(m) {
  const u = photoUrl(m);
  return u ? `<img src="${u}" alt="" loading="lazy">` : `<div class="placeholder">${esc(initials(m.name))}</div>`;
}

let persistAsked = false;
async function requestPersist() {
  if (persistAsked || !navigator.storage || !navigator.storage.persist) return;
  persistAsked = true;
  try { await navigator.storage.persist(); } catch (e) { /* nič */ }
}

/* ---------------- Toast ---------------- */
let toastTimer;
function toast(msg, opts = {}) {
  const t = $('#toast');
  clearTimeout(toastTimer);
  t.className = 'toast' + (opts.gold ? ' gold' : '');
  t.innerHTML = `<span>${esc(msg)}</span>${opts.action ? `<button type="button">${esc(opts.action)}</button>` : ''}`;
  t.hidden = false;
  if (opts.action) $('button', t).onclick = () => { t.hidden = true; opts.onAction(); };
  toastTimer = setTimeout(() => { t.hidden = true; }, opts.ms || (opts.action ? 5000 : 2200));
}

/* ---------------- Router ---------------- */
let cleanup = null;
let homeScroll = 0;
let lastRoute = '';

function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  if (lastRoute === '' || lastRoute === '/') homeScroll = window.scrollY;
  const h = location.hash.slice(1) || '/';
  const parts = h.split('/').filter(Boolean);
  const name = parts[0] || '';
  lastRoute = h;

  if (!name) viewHome();
  else if (name === 'stroj' && parts[1]) viewMachine(parts[1]);
  else if (name === 'novy') viewForm(null);
  else if (name === 'upravit' && parts[1]) viewForm(parts[1]);
  else if (name === 'dnes') viewToday();
  else if (name === 'nastavenia') viewSettings();
  else { location.replace('#/'); return; }

  if (name) window.scrollTo(0, 0);
  else requestAnimationFrame(() => window.scrollTo(0, homeScroll));

  const tab = ['dnes', 'nastavenia'].includes(name) ? name : '';
  $$('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
}

/* =========================================================
   Domov – zoznam strojov
   ========================================================= */
let homeQuery = '';
let homeCat = 'Všetko';

function viewHome() {
  const n = machines.length;
  if (!n) {
    app.innerHTML = `
      <header class="top"><div><p class="brand">GYMBRO</p><h1>Moje stroje</h1></div></header>
      <div class="empty">
        <svg class="big-ico" viewBox="0 0 24 24">${ICON.camera.replace(/<\/?svg[^>]*>/g, '')}</svg>
        <h2>Pridaj svoj prvý stroj</h2>
        <p>Odfoť stroj vo svojom fitku, pomenuj ho a odteraz si k nemu budeš zapisovať váhy.</p>
        <a class="btn primary" href="#/novy">${ICON.plus} Pridať stroj</a>
      </div>`;
    return;
  }

  const cats = CATS.filter((c) => machines.some((m) => (m.category || 'Iné') === c));
  if (homeCat !== 'Všetko' && !cats.includes(homeCat)) homeCat = 'Všetko';

  app.innerHTML = `
    <header class="top">
      <div><p class="brand">GYMBRO</p><h1>Moje stroje</h1><p class="sub">${n} ${plural(n, 'stroj', 'stroje', 'strojov')}</p></div>
    </header>
    <div class="search"><input id="q" type="search" placeholder="Hľadať stroj…" value="${esc(homeQuery)}" autocomplete="off" enterkeyhint="search"></div>
    ${cats.length > 1 ? `<div class="chips" id="chips">${['Všetko', ...cats].map((c) => `<button class="chip${c === homeCat ? ' on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
    <div id="list"></div>
    <a href="#/novy" class="fab" aria-label="Pridať stroj">${ICON.plus}</a>`;

  const q = $('#q');
  q.addEventListener('input', () => { homeQuery = q.value; renderList(); });
  const chips = $('#chips');
  if (chips) chips.addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    homeCat = b.dataset.cat;
    $$('.chip', chips).forEach((c) => c.classList.toggle('on', c === b));
    renderList();
  });
  renderList();
}

function renderList() {
  const list = $('#list');
  if (!list) return;
  const q = homeQuery.trim().toLowerCase();
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const nq = norm(q);
  const today = todayKey();

  const filtered = machines
    .filter((m) => homeCat === 'Všetko' || (m.category || 'Iné') === homeCat)
    .filter((m) => !nq || norm(m.name).includes(nq) || norm(m.note || '').includes(nq));

  if (!filtered.length) {
    list.innerHTML = `<p class="pad muted" style="padding-top:12px">Nič sa nenašlo.</p>`;
    return;
  }

  const groups = CATS.map((c) => ({ c, items: filtered.filter((m) => (m.category || 'Iné') === c) })).filter((g) => g.items.length);
  const showHeads = homeCat === 'Všetko' && groups.length > 1;

  list.innerHTML = groups.map((g) => `
    ${showHeads ? `<div class="group-h">${esc(g.c)}</div>` : ''}
    <div class="grid">
      ${g.items.sort((a, b) => a.name.localeCompare(b.name, 'sk')).map((m) => {
        const ss = sessionsOf(setsOf(m.id));
        const last = ss[ss.length - 1];
        const top = last ? topSet(last.sets) : null;
        return `
        <a class="card" href="#/stroj/${m.id}">
          <div class="ph">${thumbHtml(m)}</div>
          ${last && last.date === today ? '<span class="badge">dnes ✓</span>' : ''}
          <div class="info">
            <div class="name">${esc(m.name)}</div>
            <div class="last">${top ? `<b class="num">${fmtNum(top.weight)} kg</b> × ${top.reps}` : '<span class="muted small">bez záznamu</span>'}</div>
            ${last ? `<div class="when">${relDay(last.date)}</div>` : ''}
          </div>
        </a>`;
      }).join('')}
    </div>`).join('');
}

/* =========================================================
   Detail stroja – zapisovanie sérií
   ========================================================= */
function viewMachine(id) {
  const m = machines.find((x) => x.id === id);
  if (!m) { location.replace('#/'); return; }

  const all = setsOf(id);
  const sess = sessionsOf(all);
  const today = todayKey();
  const todaySets = all.filter((s) => s.date === today);
  const prev = [...sess].reverse().find((s) => s.date !== today);
  const step = m.step || 2.5;

  let preW, preR;
  if (todaySets.length) { const l = todaySets[todaySets.length - 1]; preW = l.weight; preR = l.reps; }
  else if (prev) { preW = prev.sets[0].weight; preR = prev.sets[0].reps; }
  else { preW = m.startWeight != null ? m.startWeight : ''; preR = 10; }

  const pr = topSet(all);
  const best1rm = all.reduce((b, s) => Math.max(b, s.reps > 0 ? s.weight * (1 + Math.min(s.reps, 15) / 30) : 0), 0);
  const url = photoUrl(m);

  app.innerHTML = `
    <header class="bar">
      <a href="#/" class="icon-btn" aria-label="Späť">${ICON.back}</a>
      <span class="bar-title"></span>
      <a href="#/upravit/${m.id}" class="icon-btn">Upraviť</a>
    </header>

    <div class="hero" id="hero">${url ? `<img src="${url}" alt="${esc(m.name)}">` : `<div class="placeholder">${esc(initials(m.name))}</div>`}</div>
    <div class="m-head">
      <h1>${esc(m.name)}</h1>
      <div class="meta">${esc(m.category || 'Iné')} · krok ${fmtNum(step)} kg</div>
    </div>
    ${m.note ? `<div class="note"><span class="lbl">Nastavenie</span>${esc(m.note)}</div>` : ''}

    <section class="sect">
      ${prev
        ? `<h2>Minule <span class="muted">· ${fmtDate(prev.date)} (${relDay(prev.date)})</span></h2>
           <div class="setchips">${prev.sets.map((s) => setChip(s)).join('')}</div>`
        : `<h2>Prvý tréning na tomto stroji</h2><p class="muted small">Zapíš si prvú sériu a nabudúce ju tu uvidíš.</p>`}
    </section>

    <section class="sect highlight">
      <div class="field">
        <label for="w">Váha (kg) <span class="lbl-tip">ťukni na číslo a prepíš</span></label>
        <div class="stepper">
          <button type="button" data-f="w" data-d="-1" aria-label="Menej">−</button>
          <input id="w" type="text" inputmode="decimal" value="${preW === '' ? '' : fmtNum(preW)}" placeholder="0" autocomplete="off">
          <button type="button" data-f="w" data-d="1" aria-label="Viac">+</button>
        </div>
      </div>
      <div class="field">
        <label for="r">Opakovania</label>
        <div class="stepper">
          <button type="button" data-f="r" data-d="-1" aria-label="Menej">−</button>
          <input id="r" type="text" inputmode="numeric" value="${preR}" autocomplete="off">
          <button type="button" data-f="r" data-d="1" aria-label="Viac">+</button>
        </div>
      </div>
      <button class="btn primary big" id="logBtn" type="button">Zapísať sériu</button>
      <div class="rest" id="rest" hidden>Od poslednej série <b id="restT">0:00</b></div>
    </section>

    ${todaySets.length ? `
    <section class="sect">
      <h2>Dnes <span class="muted">· ${todaySets.length} ${plural(todaySets.length, 'séria', 'série', 'sérií')}</span></h2>
      <ol class="today-list">
        ${todaySets.map((s, i) => `
          <li>
            <span class="n">${i + 1}.</span>
            <span class="v">${fmtNum(s.weight)} <small>kg</small> × ${s.reps}</span>
            <span class="t">${timeOf(s.ts)}</span>
            <button class="del" data-del="${s.id}" aria-label="Vymazať sériu">${ICON.x}</button>
          </li>`).join('')}
      </ol>
    </section>` : ''}

    ${all.length ? `
    <div class="stats">
      <div class="stat"><div class="k">Rekord</div><div class="v">${fmtNum(pr.weight)}<small> kg</small></div><div class="s">× ${pr.reps} · ${fmtDate(pr.date, false)}</div></div>
      <div class="stat"><div class="k">Odhad 1RM</div><div class="v">${fmtNum(Math.round(best1rm * 2) / 2)}<small> kg</small></div><div class="s">max na 1 opak.</div></div>
      <div class="stat"><div class="k">Tréningy</div><div class="v">${sess.length}</div><div class="s">${all.length} ${plural(all.length, 'séria', 'série', 'sérií')}</div></div>
    </div>

    <section class="sect">
      <h2>Progres <span class="muted">· najťažšia séria</span></h2>
      <div class="chart" id="chart"></div>
    </section>

    <section class="sect">
      <h2>História</h2>
      <div class="hist" id="hist"></div>
    </section>` : ''}
  `;

  // Názov v hornej lište sa objaví až po zrolovaní
  const barTitle = $('.bar-title');
  const onScroll = () => { barTitle.textContent = window.scrollY > 260 ? m.name : ''; };
  window.addEventListener('scroll', onScroll, { passive: true });
  requestAnimationFrame(onScroll);

  $('#hero').addEventListener('click', (e) => e.currentTarget.classList.toggle('contain'));

  const wIn = $('#w');
  const rIn = $('#r');
  app.querySelectorAll('.stepper button').forEach((b) => {
    b.addEventListener('click', () => {
      const d = Number(b.dataset.d);
      if (b.dataset.f === 'w') {
        let v = parseNum(wIn.value); if (isNaN(v)) v = 0;
        v = Math.max(0, Math.round((v + d * step) * 100) / 100);
        wIn.value = fmtNum(v);
      } else {
        let v = parseInt(rIn.value, 10); if (isNaN(v)) v = 0;
        rIn.value = Math.max(1, v + d);
      }
      if (navigator.vibrate) navigator.vibrate(8);
    });
  });
  [wIn, rIn].forEach((inp) => inp.addEventListener('focus', () => inp.select()));

  $('#logBtn').addEventListener('click', async () => {
    const w = parseNum(wIn.value);
    const r = parseInt(rIn.value, 10);
    if (isNaN(w) || w < 0) { toast('Zadaj váhu'); wIn.focus(); return; }
    if (isNaN(r) || r < 1) { toast('Zadaj počet opakovaní'); rIn.focus(); return; }
    const ts = Date.now();
    const s = { id: uid(), machineId: id, weight: w, reps: r, ts, date: dayKey(ts) };
    const isPr = all.length > 0 && (w > pr.weight || (w === pr.weight && r > pr.reps));
    await DB.put('sets', s);
    sets.push(s);
    requestPersist();
    if (navigator.vibrate) navigator.vibrate(isPr ? [40, 60, 40] : 30);
    const y = window.scrollY;
    if (cleanup) { cleanup(); cleanup = null; }
    viewMachine(id);
    window.scrollTo(0, y);
    toast(isPr ? `Nový rekord! ${fmtNum(w)} kg × ${r}` : `Zapísané: ${fmtNum(w)} kg × ${r}`, { gold: isPr });
  });

  app.querySelectorAll('[data-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      const s = sets.find((x) => x.id === b.dataset.del);
      if (!s) return;
      await DB.del('sets', s.id);
      sets = sets.filter((x) => x.id !== s.id);
      const y = window.scrollY;
      if (cleanup) { cleanup(); cleanup = null; }
      viewMachine(id);
      window.scrollTo(0, y);
      toast('Séria vymazaná', {
        action: 'Späť',
        onAction: async () => {
          await DB.put('sets', s);
          sets.push(s); sets.sort((a, b2) => a.ts - b2.ts);
          if (location.hash === `#/stroj/${id}`) { const y2 = window.scrollY; if (cleanup) { cleanup(); cleanup = null; } viewMachine(id); window.scrollTo(0, y2); }
        },
      });
    });
  });

  // Časovač od poslednej série
  let timer = null;
  const lastToday = todaySets[todaySets.length - 1];
  if (lastToday) {
    const rest = $('#rest'), restT = $('#restT');
    const tick = () => {
      const sec = Math.floor((Date.now() - lastToday.ts) / 1000);
      if (sec > 20 * 60) { rest.hidden = true; return; }
      rest.hidden = false;
      restT.textContent = `${Math.floor(sec / 60)}:${pad(sec % 60)}`;
    };
    tick();
    timer = setInterval(tick, 1000);
  }

  // Graf a história
  if (all.length) {
    const chartEl = $('#chart');
    renderChart(chartEl, sess);
    const onResize = () => renderChart(chartEl, sess);
    window.addEventListener('resize', onResize);
    renderHistory($('#hist'), sess, today);
    cleanup = () => { clearInterval(timer); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onResize); };
  } else {
    cleanup = () => { clearInterval(timer); window.removeEventListener('scroll', onScroll); };
  }
}

function setChip(s) {
  return `<span class="sc">${fmtNum(s.weight)}<small>kg</small><span class="x">×</span>${s.reps}</span>`;
}

function renderHistory(el, sess, today) {
  const past = [...sess].reverse();
  let shown = 8;
  const draw = () => {
    el.innerHTML = past.slice(0, shown).map((s) => {
      const vol = s.sets.reduce((a, x) => a + x.weight * x.reps, 0);
      return `
      <div class="hist-row">
        <div class="d"><span>${s.date === today ? 'Dnes' : fmtDate(s.date)}</span><span class="num">${fmtNum(Math.round(vol))} kg objem</span></div>
        <div class="setchips">${s.sets.map((x) => setChip(x)).join('')}</div>
      </div>`;
    }).join('') + (past.length > shown ? `<button class="btn more" type="button">Zobraziť staršie (${past.length - shown})</button>` : '');
    const more = $('.more', el);
    if (more) more.onclick = () => { shown += 15; draw(); };
  };
  draw();
}

/* ---------------- Graf (SVG) ---------------- */
function niceStep(range, count) {
  const raw = range / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

function renderChart(el, sess) {
  const pts = sess.slice(-24).map((s) => { const t = topSet(s.sets); return { date: s.date, v: t.weight, reps: t.reps }; });
  if (pts.length < 2) {
    el.innerHTML = '<p class="muted small">Graf sa zobrazí po druhom tréningu.</p>';
    return;
  }
  const W = Math.max(260, el.clientWidth || 320), H = 180;
  const L = 34, R = 14, T = 26, B = 24;
  let lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
  if (hi - lo < 4) { lo -= 2; hi += 2; }
  const stepv = niceStep(hi - lo, 3);
  lo = Math.max(0, Math.floor(lo / stepv) * stepv);
  hi = Math.ceil(hi / stepv) * stepv;
  const ticks = [];
  for (let v = lo; v <= hi + 1e-9; v += stepv) ticks.push(Math.round(v * 100) / 100);

  const x = (i) => L + (i * (W - L - R)) / (pts.length - 1);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = `${line}L${x(pts.length - 1).toFixed(1)},${H - B}L${x(0).toFixed(1)},${H - B}Z`;
  const short = (k) => { const d = keyToDate(k); return `${d.getDate()}. ${d.getMonth() + 1}.`; };
  const lastP = pts[pts.length - 1];

  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Graf najťažšej série za tréning">
      <defs><linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#a974ff" stop-opacity="0.28"/><stop offset="1" stop-color="#a974ff" stop-opacity="0"/>
      </linearGradient></defs>
      ${ticks.map((t) => `<line class="grid-l" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${fmtNum(t)}</text>`).join('')}
      <text class="tick" x="${x(0)}" y="${H - 6}" text-anchor="start">${short(pts[0].date)}</text>
      <text class="tick" x="${x(pts.length - 1)}" y="${H - 6}" text-anchor="end">${short(lastP.date)}</text>
      <path class="area" d="${area}"/>
      <path class="line" d="${line}"/>
      <line class="cross" id="cross" x1="0" x2="0" y1="${T - 6}" y2="${H - B}" visibility="hidden"/>
      ${pts.map((p, i) => `<circle class="dot" data-i="${i}" cx="${x(i)}" cy="${y(p.v)}" r="4"/>`).join('')}
      <text class="lbl-last" x="${x(pts.length - 1)}" y="${y(lastP.v) - 12}" text-anchor="end">${fmtNum(lastP.v)} kg</text>
      <rect x="0" y="0" width="${W}" height="${H}" fill="transparent" id="hit"/>
    </svg>
    <div class="tip" id="tip" hidden></div>`;

  const svg = $('svg', el), tip = $('#tip', el), cross = $('#cross', el);
  const dots = $$('.dot', el);
  const show = (clientX) => {
    const rect = svg.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * W;
    let i = Math.round(((px - L) / (W - L - R)) * (pts.length - 1));
    i = Math.max(0, Math.min(pts.length - 1, i));
    const p = pts[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    dots.forEach((d, j) => d.classList.toggle('active', j === i));
    tip.hidden = false;
    tip.innerHTML = `<b>${fmtNum(p.v)} kg</b> × ${p.reps}<br><span class="muted">${fmtDate(p.date)}</span>`;
    const left = (x(i) / W) * rect.width;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.max(half, Math.min(rect.width - half, left))}px`;
    tip.style.top = `${(y(p.v) / H) * rect.height - tip.offsetHeight - 12}px`;
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.classList.remove('active')); };
  svg.addEventListener('pointermove', (e) => show(e.clientX));
  svg.addEventListener('pointerdown', (e) => show(e.clientX));
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
}

/* =========================================================
   Formulár – nový / upraviť stroj (s fotkou)
   ========================================================= */
async function compressImage(file, max = 1280, quality = 0.82) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('img')); i.src = url; });
    let w = img.naturalWidth, h = img.naturalHeight;
    const s = Math.min(1, max / Math.max(w, h));
    w = Math.round(w * s); h = Math.round(h * s);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
    return blob || file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function viewForm(id) {
  const m = id ? machines.find((x) => x.id === id) : null;
  if (id && !m) { location.replace('#/'); return; }

  let photo = m ? m.photo || null : null;
  let previewUrl = null;
  let cat = m ? m.category || '' : '';
  let step = m ? m.step || 2.5 : 2.5;
  const backHref = m ? `#/stroj/${m.id}` : '#/';

  app.innerHTML = `
    <header class="bar">
      <a href="${backHref}" class="icon-btn" aria-label="Späť">${ICON.back}</a>
      <span class="bar-title">${m ? 'Upraviť stroj' : 'Nový stroj'}</span>
      <span style="min-width:44px"></span>
    </header>
    <form class="form" id="form" autocomplete="off">
      <div>
        <div class="photo-pick" id="pp"></div>
        <div class="row2" style="margin-top:10px">
          <label class="btn file-btn">${ICON.camera} Odfotiť<input type="file" accept="image/*" capture="environment" id="cam"></label>
          <label class="btn file-btn">${ICON.image} Galéria<input type="file" accept="image/*" id="gal"></label>
        </div>
        <button type="button" class="link-btn" id="rmPhoto" hidden>Odstrániť fotku</button>
      </div>

      <div>
        <label class="lbl-s" for="name">Názov stroja</label>
        <input class="input" id="name" maxlength="60" placeholder="napr. Leg press, Bench press…" value="${esc(m ? m.name : '')}" enterkeyhint="done">
      </div>

      <div>
        <span class="lbl-s">Partia</span>
        <div class="chips wrap" id="cats">${CATS.map((c) => `<button type="button" class="chip${c === cat ? ' on' : ''}" data-cat="${c}">${c}</button>`).join('')}</div>
      </div>

      <div>
        <div class="row2">
          <div>
            <label class="lbl-s" for="startW">Tvoja váha (kg)</label>
            <input class="input num" id="startW" type="text" inputmode="decimal" placeholder="napr. 50" autocomplete="off"
              value="${m && m.startWeight != null ? fmtNum(m.startWeight) : ''}">
          </div>
          <div>
            <label class="lbl-s" for="step">Krok + / − (kg)</label>
            <input class="input num" id="step" type="text" inputmode="decimal" placeholder="2,5" autocomplete="off" value="${fmtNum(step)}">
          </div>
        </div>
        <p class="hint">Váhu napíš ručne – s ňou začneš pri prvej sérii. Pri každom zápise ju môžeš kedykoľvek prepísať.</p>
      </div>

      <div>
        <label class="lbl-s" for="note">Nastavenie stroja (nepovinné)</label>
        <textarea class="input" id="note" maxlength="300" placeholder="napr. sedadlo na 4, opierka v 2. dierke">${esc(m ? m.note || '' : '')}</textarea>
      </div>

      <button class="btn primary big" type="submit">${m ? 'Uložiť zmeny' : 'Pridať stroj'}</button>
      ${m ? '<button class="btn danger full" type="button" id="delBtn">Vymazať stroj</button>' : ''}
    </form>`;

  const pp = $('#pp');
  const rm = $('#rmPhoto');
  const drawPhoto = (busy = false) => {
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    if (photo) {
      previewUrl = URL.createObjectURL(photo);
      pp.className = 'photo-pick has';
      pp.innerHTML = `<img src="${previewUrl}" alt="">`;
    } else {
      pp.className = 'photo-pick';
      pp.innerHTML = `${ICON.camera}<div><b style="color:var(--text)">Odfoť stroj</b><br><span class="small">aby si ho vo fitku hneď spoznal</span></div>`;
    }
    if (busy) pp.insertAdjacentHTML('beforeend', '<div class="busy">Spracúvam fotku…</div>');
    rm.hidden = !photo;
  };
  drawPhoto();

  const onFile = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    drawPhoto(true);
    try { photo = await compressImage(f); }
    catch (err) { toast('Fotku sa nepodarilo načítať'); }
    drawPhoto();
  };
  $('#cam').addEventListener('change', onFile);
  $('#gal').addEventListener('change', onFile);
  pp.addEventListener('click', () => $('#cam').click());
  rm.addEventListener('click', () => { photo = null; drawPhoto(); });

  $('#cats').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    cat = cat === b.dataset.cat ? '' : b.dataset.cat;
    $$('#cats .chip').forEach((c) => c.classList.toggle('on', c.dataset.cat === cat));
  });
  [$('#startW'), $('#step')].forEach((inp) => inp.addEventListener('focus', () => inp.select()));

  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#name').value.trim();
    if (!name) { toast('Zadaj názov stroja'); $('#name').focus(); return; }
    const st = parseNum($('#step').value);
    step = st > 0 ? Math.round(st * 100) / 100 : 2.5;
    const sw = parseNum($('#startW').value);
    const startWeight = !isNaN(sw) && sw >= 0 ? Math.round(sw * 100) / 100 : null;
    const obj = {
      id: m ? m.id : uid(),
      name,
      category: cat || 'Iné',
      note: $('#note').value.trim(),
      step,
      startWeight,
      photo,
      createdAt: m ? m.createdAt : Date.now(),
      updatedAt: Date.now(),
    };
    await DB.put('machines', obj);
    const i = machines.findIndex((x) => x.id === obj.id);
    if (i >= 0) machines[i] = obj; else machines.push(obj);
    requestPersist();
    toast(m ? 'Uložené' : 'Stroj pridaný');
    location.replace(`#/stroj/${obj.id}`);
  });

  const del = $('#delBtn');
  if (del) del.addEventListener('click', async () => {
    const cnt = setsOf(m.id).length;
    const msg = cnt
      ? `Naozaj vymazať „${m.name}“ aj s ${cnt} ${plural(cnt, 'zapísanou sériou', 'zapísanými sériami', 'zapísanými sériami')}? Toto sa nedá vrátiť.`
      : `Naozaj vymazať „${m.name}“?`;
    if (!confirm(msg)) return;
    const ids = setsOf(m.id).map((s) => s.id);
    await DB.delMany('sets', ids);
    await DB.del('machines', m.id);
    sets = sets.filter((s) => s.machineId !== m.id);
    machines = machines.filter((x) => x.id !== m.id);
    const c = photoCache.get(m.id); if (c) { URL.revokeObjectURL(c.url); photoCache.delete(m.id); }
    toast('Stroj vymazaný');
    location.replace('#/');
  });

  cleanup = () => { if (previewUrl) URL.revokeObjectURL(previewUrl); };
}

/* =========================================================
   Tréningy – dnes + história
   ========================================================= */
function viewToday() {
  const today = todayKey();
  const byDate = sessionsOf(sets).reverse();
  const todaySess = byDate.find((s) => s.date === today);
  const past = byDate.filter((s) => s.date !== today);
  const mName = (id) => (machines.find((m) => m.id === id) || { name: '(vymazaný)' }).name;

  const groupByMachine = (ss) => {
    const map = new Map();
    for (const s of ss) { if (!map.has(s.machineId)) map.set(s.machineId, []); map.get(s.machineId).push(s); }
    return [...map.entries()];
  };
  const volume = (ss) => ss.reduce((a, s) => a + s.weight * s.reps, 0);

  let todayHtml;
  if (todaySess) {
    const groups = groupByMachine(todaySess.sets);
    todayHtml = `
      <div class="sum">
        <div class="stat"><div class="k">Stroje</div><div class="v">${groups.length}</div></div>
        <div class="stat"><div class="k">Série</div><div class="v">${todaySess.sets.length}</div></div>
        <div class="stat"><div class="k">Objem</div><div class="v">${fmtNum(Math.round(volume(todaySess.sets)))}<small> kg</small></div></div>
      </div>
      <section class="sect">
        ${groups.map(([mid, ss]) => {
          const m = machines.find((x) => x.id === mid);
          return `
          <div class="wk-block">
            <a class="wk-m" href="#/stroj/${mid}">
              <div class="th">${m ? thumbHtml(m) : ''}</div>
              <div class="nm">${esc(mName(mid))}<small>${ss.length} ${plural(ss.length, 'séria', 'série', 'sérií')} · od ${timeOf(ss[0].ts)}</small></div>
            </a>
            <div class="setchips">${ss.map((s) => setChip(s)).join('')}</div>
          </div>`;
        }).join('')}
      </section>`;
  } else {
    todayHtml = `
      <div class="empty" style="margin-top:4px">
        <h2>Dnes zatiaľ nič</h2>
        <p>Vyber stroj a zapíš prvú sériu – tu sa ti potom zobrazí celý dnešný tréning.</p>
        <a class="btn primary" href="#/">Vybrať stroj</a>
      </div>`;
  }

  app.innerHTML = `
    <header class="top"><div><h1>Tréningy</h1><p class="sub">Dnes · ${fmtDate(today)}</p></div></header>
    ${todayHtml}
    ${past.length ? `
    <section class="sect">
      <h2>Predchádzajúce tréningy</h2>
      <div class="past" id="past"></div>
    </section>` : ''}`;

  const pastEl = $('#past');
  if (pastEl) {
    let shown = 20;
    const draw = () => {
      pastEl.innerHTML = past.slice(0, shown).map((s) => {
        const groups = groupByMachine(s.sets);
        return `
        <div class="past-row">
          <details>
            <summary>
              <div class="top-l"><span class="dt">${fmtDate(s.date)} <span class="muted small">· ${relDay(s.date)}</span></span><span class="ct">${s.sets.length} ${plural(s.sets.length, 'séria', 'série', 'sérií')}</span></div>
              <div class="nms">${groups.map(([mid]) => esc(mName(mid))).join(', ')}</div>
            </summary>
            <div class="past-detail">
              ${groups.map(([mid, ss]) => `<div><a class="pm" href="#/stroj/${mid}" style="display:block">${esc(mName(mid))}</a><div class="setchips">${ss.map((x) => setChip(x)).join('')}</div></div>`).join('')}
            </div>
          </details>
        </div>`;
      }).join('') + (past.length > shown ? `<button class="btn more" type="button">Zobraziť staršie (${past.length - shown})</button>` : '');
      const more = $('.more', pastEl);
      if (more) more.onclick = () => { shown += 30; draw(); };
    };
    draw();
  }
}

/* =========================================================
   Nastavenia – záloha, inštalácia, úložisko
   ========================================================= */
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });

const blobToDataUrl = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
const dataUrlToBlob = async (u) => (await fetch(u)).blob();

async function exportBackup() {
  const ms = [];
  for (const m of machines) ms.push({ ...m, photo: m.photo ? await blobToDataUrl(m.photo) : null });
  const data = { app: 'gymbro', version: 1, exportedAt: new Date().toISOString(), machines: ms, sets };
  const fname = `gymbro-zaloha-${todayKey()}.json`;
  if (IS_APP) {
    const res = window.GymbroAndroid.saveBackup(fname, JSON.stringify(data));
    if (res === 'saved') toast('Záloha uložená do Stiahnuté/GYMBRO', { ms: 3500 });
    else if (res !== 'share') throw new Error('save failed');
    return;
  }
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], fname, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: 'GYMBRO záloha' }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { toast('Toto nie je platná záloha'); return; }
  if (!data || !['gymbro', 'gymlog'].includes(data.app) || !Array.isArray(data.machines) || !Array.isArray(data.sets)) { toast('Toto nie je záloha z GYMBRO'); return; }
  if (!confirm(`Záloha obsahuje ${data.machines.length} ${plural(data.machines.length, 'stroj', 'stroje', 'strojov')} a ${data.sets.length} sérií. Pridať ich do aplikácie? (Existujúce záznamy s rovnakým ID sa prepíšu.)`)) return;
  const ms = [];
  for (const m of data.machines) ms.push({ ...m, photo: m.photo ? await dataUrlToBlob(m.photo) : null });
  await DB.putMany('machines', ms);
  await DB.putMany('sets', data.sets);
  await loadAll();
  toast('Záloha obnovená ✓');
  viewSettings();
}

async function viewSettings() {
  const standalone = IS_APP || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const lastBackup = localStorage.getItem('gymlog-last-backup');

  app.innerHTML = `
    <header class="top"><div><h1>Nastavenia</h1></div></header>

    <section class="sect">
      <h2>Záloha dát</h2>
      <div class="set-list">
        <p>Všetko (stroje, fotky aj váhy) je uložené iba v tomto telefóne. Raz za čas si stiahni zálohu – keby si vymazal prehliadač alebo menil telefón.</p>
        <p class="small">Posledná záloha: <b style="color:var(--text)">${lastBackup ? fmtDate(dayKey(Number(lastBackup))) : 'zatiaľ nikdy'}</b></p>
        <button class="btn primary full" id="exp" type="button">${ICON.download} Stiahnuť zálohu</button>
        <label class="btn full file-btn">${ICON.upload} Obnoviť zo zálohy<input type="file" accept="application/json,.json" id="imp"></label>
      </div>
    </section>

    ${standalone ? '' : `
    <section class="sect">
      <h2>Pridať na plochu</h2>
      <div class="set-list">
        <p>Aplikácia sa potom otvára ako normálna appka a funguje aj bez internetu.</p>
        ${installEvt ? `<button class="btn primary full" id="inst" type="button">Nainštalovať GYMBRO</button>` : isIOS
          ? `<ol class="steps"><li>Otvor túto stránku v <b>Safari</b></li><li>Ťukni na <b>Zdieľať</b> (štvorček so šípkou)</li><li>Vyber <b>Pridať na plochu</b></li></ol>`
          : `<ol class="steps"><li>V Chrome ťukni na <b>⋮</b> vpravo hore</li><li>Vyber <b>Pridať na plochu</b> / <b>Inštalovať aplikáciu</b></li></ol>`}
      </div>
    </section>`}

    <section class="sect">
      <h2>Prehľad</h2>
      <div id="info">
        <div class="kv"><span>Stroje</span><span>${machines.length}</span></div>
        <div class="kv"><span>Zapísané série</span><span>${sets.length}</span></div>
        <div class="kv"><span>Tréningy</span><span>${new Set(sets.map((s) => s.date)).size}</span></div>
        <div class="kv"><span>Využité miesto</span><span id="usage">…</span></div>
        <div class="kv"><span>Trvalé úložisko</span><span id="pers">…</span></div>
      </div>
    </section>

    <section class="sect">
      <h2>Vymazať všetko</h2>
      <div class="set-list">
        <p>Odstráni všetky stroje, fotky aj zapísané váhy z tohto telefónu.</p>
        <button class="btn danger full" id="wipe" type="button">Vymazať všetky dáta</button>
      </div>
    </section>
    <p class="muted small" style="text-align:center;margin-top:18px">GYMBRO · funguje offline</p>`;

  $('#exp').addEventListener('click', async () => {
    const b = $('#exp'); b.disabled = true; b.textContent = 'Pripravujem…';
    try { await exportBackup(); localStorage.setItem('gymlog-last-backup', String(Date.now())); }
    catch (e) { toast('Zálohu sa nepodarilo vytvoriť'); }
    if (location.hash === '#/nastavenia') viewSettings();
  });
  $('#imp').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importBackup(f); });
  const inst = $('#inst');
  if (inst) inst.addEventListener('click', async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; viewSettings(); });

  $('#wipe').addEventListener('click', async () => {
    if (!confirm('Naozaj vymazať VŠETKY stroje, fotky a váhy? Toto sa nedá vrátiť.')) return;
    if (!confirm('Si si istý? Odporúčam si najprv stiahnuť zálohu.')) return;
    await DB.clear('sets'); await DB.clear('machines');
    machines = []; sets = [];
    photoCache.forEach((c) => URL.revokeObjectURL(c.url)); photoCache.clear();
    toast('Všetko vymazané');
    location.hash = '#/';
  });

  if (navigator.storage && navigator.storage.estimate) {
    try { const est = await navigator.storage.estimate(); const u = $('#usage'); if (u) u.textContent = `${fmtNum(Math.round((est.usage || 0) / 1e5) / 10)} MB`; } catch (e) { /* nič */ }
  } else { const u = $('#usage'); if (u) u.textContent = '–'; }
  if (navigator.storage && navigator.storage.persisted) {
    try { const p = await navigator.storage.persisted(); const el = $('#pers'); if (el) el.textContent = p ? 'áno' : 'nie'; } catch (e) { /* nič */ }
  } else { const el = $('#pers'); if (el) el.textContent = '–'; }
}

/* ---------------- Štart ---------------- */
async function start() {
  try {
    db = await openDB();
    await loadAll();
  } catch (e) {
    app.innerHTML = `<div class="empty"><h2>Úložisko nie je dostupné</h2><p>Prehliadač nepovolil ukladanie dát (napr. v anonymnom režime). Otvor aplikáciu v normálnom okne.</p></div>`;
    return;
  }
  window.addEventListener('hashchange', route);
  route();

  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  if ('serviceWorker' in navigator && secure && !IS_APP) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
start();
