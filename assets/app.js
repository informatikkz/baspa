/* BASPA AI — интерактивті тарихи газет платформасы */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const paras = t => String(t || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('');
const lines = t => String(t || '').split('\n').map(s => s.trim()).filter(Boolean);
const safeSrc = s => (typeof s === 'string' && (/^img\//.test(s) || /^data:image\//.test(s) || /^https:\/\//.test(s))) ? s : '';
const clone = o => JSON.parse(JSON.stringify(o));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

/* Админ құпиясөзі тек хэш түрінде сақталады. Бұл — тек интерфейсті ашатын қарапайым кілт;
   сайттағы өзгерістерді шын мәнінде GitHub токені қорғайды. */
const PASS_HASH = '950a9b7ab591c52bebaea77f1d0860aaee1067e72edcce4d8768761bdd0a49cd';
const K = { work: 'baspa.work', base: 'baspa.base', gh: 'baspa.gh', admin: 'baspa.admin', notes: 'baspa.notes' };
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};

/* ---------- Supabase ---------- */
const CFG = window.BASPA_CONFIG || {};
const SB = CFG.supabaseUrl && CFG.supabaseAnonKey ? { url: String(CFG.supabaseUrl).replace(/\/+$/, ''), key: CFG.supabaseAnonKey } : null;
K.sess = 'baspa.sess';
function saveSess(d) { ls.set(K.sess, { at: d.access_token, rt: d.refresh_token, exp: Date.now() + ((d.expires_in || 3600) - 60) * 1000 }); }
async function sbAuth(body, grant) {
  const r = await fetch(`${SB.url}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: SB.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { const e = new Error(r.status + ': ' + (await r.text()).slice(0, 160)); e.status = r.status; throw e; }
  saveSess(await r.json());
}
async function sbToken() {
  let s = ls.get(K.sess, null);
  if (!s) { const e = new Error('Сессия жоқ'); e.status = 401; throw e; }
  if (Date.now() > s.exp) {
    try { await sbAuth({ refresh_token: s.rt }, 'refresh_token'); } catch (e) { ls.del(K.sess); e.status = 401; throw e; }
    s = ls.get(K.sess, null);
  }
  return s.at;
}
async function sbFetch(path, opt = {}, auth = false) {
  const h = Object.assign({ apikey: SB.key }, auth ? { Authorization: 'Bearer ' + (await sbToken()) } : {}, opt.headers || {});
  const r = await fetch(SB.url + path, Object.assign({}, opt, { headers: h }));
  if (!r.ok) { const e = new Error(r.status + ': ' + (await r.text()).slice(0, 200)); e.status = r.status; throw e; }
  const ct = r.headers.get('content-type') || '';
  return ct.indexOf('json') >= 0 ? r.json() : r.text();
}
function dataUriBlob(u) { const m = u.match(/^data:([^;]+);base64,(.*)$/); const bin = atob(m[2]); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: m[1] }); }
let saveTimer = null, saving = false, saveAgain = false, saveState = '', lastSaved = '';
function scheduleSave() { if (!SB || !ADMIN) return; clearTimeout(saveTimer); saveState = 'pending'; paintSave(); saveTimer = setTimeout(saveNow, 1500); }
function paintSave() {
  const el = $('#savest'); if (!el) return;
  el.className = saveState === 'error' ? 'dirty' : 'muted';
  el.textContent = saveState === 'saving' ? 'Сақталуда…' : saveState === 'pending' ? 'Өзгеріс бар, сақталады…' : saveState === 'error' ? 'Сақталмады! «Қазір сақтау» батырмасын басыңыз' : lastSaved ? '✓ Барлығы сақталды, ' + lastSaved : '✓ Сайттағы нұсқа';
}
async function saveNow() {
  if (!SB || !ADMIN) return;
  clearTimeout(saveTimer);
  if (saving) { saveAgain = true; return; }
  saving = true; saveState = 'saving'; paintSave();
  try {
    const RX = /data:image\/(\w+);base64,[A-Za-z0-9+\/=]+/g, uris = new Set();
    const scan = o => { if (Array.isArray(o)) o.forEach(scan); else if (o && typeof o === 'object') { for (const k in o) { const v = o[k]; if (typeof v === 'string') (v.match(RX) || []).forEach(u => uris.add(u)); else scan(v); } } };
    scan(C);
    for (const u of uris) {
      const ext = (u.match(/^data:image\/(\w+)/)[1] || 'jpg').replace('jpeg', 'jpg'), path = `u/${uid()}.${ext}`;
      await sbFetch(`/storage/v1/object/images/${path}`, { method: 'POST', headers: { 'Content-Type': 'image/' + (ext === 'jpg' ? 'jpeg' : ext), 'x-upsert': 'true' }, body: dataUriBlob(u) }, true);
      const pub = `${SB.url}/storage/v1/object/public/images/${path}`;
      const swap = o => { if (Array.isArray(o)) o.forEach(swap); else if (o && typeof o === 'object') { for (const k in o) { const v = o[k]; if (typeof v === 'string') { if (v.indexOf(u) >= 0) o[k] = v.split(u).join(pub); } else swap(v); } } };
      swap(C);
      if ($('#rte') && postId) { const a = postById(postId); if (a) $('#rte').innerHTML = clean(a.body); }
    }
    await sbFetch('/rest/v1/site_content', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([{ id: 1, data: C, updated_at: new Date().toISOString() }]) }, true);
    PUB = clone(C); ls.set(K.base, PUB); ls.del(K.work); dirty = false;
    const d = new Date(); lastSaved = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; saveState = 'ok';
  } catch (e) {
    saveState = 'error';
    if (e.status === 401) { toast('Кіру мерзімі өтті. Қайта кіріңіз: өзгерістер осы браузерде сақталған.', 6000); ADMIN = false; renderChrome(); route(); }
    else if (e.status === 403) toast('Сақтауға рұқсат жоқ: Supabase баптауын тексеріңіз.', 6000);
    else toast('Сақтау сәтсіз: интернетті тексеріңіз.', 5000);
  } finally {
    saving = false; paintSave();
    if (saveAgain) { saveAgain = false; scheduleSave(); }
  }
}
function touch() { dirty = true; ls.set(K.work, C); if (SB) scheduleSave(); else if (!$('#adminbar .dirty')) renderChrome(false); }

let C = null;            // сайт мазмұны
let PUB = null;          // жарияланған нұсқа (салыстыру үшін)
let ADMIN = false;
let dirty = false;

const TPL = [
  { id: 'alash', name: 'Алаш үні', desc: 'Классикалық газет: бас мақала, дерек, хронология, фото, редактор жазбасы.', order: ['a','d','t','p','e'], areas: '"a a d" "t t t" "p p e"', cols: '1fr 1fr 1fr' },
  { id: 'time', name: 'Уақыт дөңгелегі', desc: 'Хронология мен сандар басты орында, мақала соның жалғасы.', order: ['t','a','d','p','e'], areas: '"t t" "a d" "p e"', cols: '1.4fr 1fr' },
  { id: 'doc', name: 'Дерек сөйлейді', desc: 'Бір құжатқа арналған арнайы шығарылым.', order: ['d','a','e','t','p'], areas: '"d a" "e a" "t t" "p p"', cols: '1fr 1.2fr' },
  { id: 'photo', name: 'Фотохроника', desc: 'Суреттер арқылы баяндалатын басылым.', order: ['p','a','e','t','d'], areas: '"p p p" "a a e" "t t d"', cols: '1fr 1fr 1fr' }
];
const BLOCK = { a: ['Мақала', '#7a1f1f'], d: ['Дерек', '#8a6a43'], t: ['Хронология', '#a8792b'], p: ['Фото', '#5c4a32'], e: ['Редактор', '#5c1414'] };

/* ---------- UI helpers ---------- */
function toast(msg, ms = 3200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms);
}
function openModal(html, narrow) {
  $('#mbody').innerHTML = html;
  $('.mbox').classList.toggle('narrow', !!narrow);
  $('#modal').hidden = false;
  const f = $('#mbody input, #mbody textarea, #mbody select, #mbody button'); if (f) f.focus();
}
function closeModal() { $('#modal').hidden = true; $('#mbody').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

/* ---------- data ---------- */
async function load() {
  let base = null;
  if (SB) { try { const rows = await sbFetch('/rest/v1/site_content?id=eq.1&select=data'); if (rows && rows[0] && rows[0].data) base = rows[0].data; } catch (e) {} }
  if (!base) { try {
    const r = await fetch('data/content.json?v=' + Date.now(), { cache: 'no-store' });
    if (r.ok) base = await r.json();
  } catch (e) {} }
  if (!base) base = ls.get(K.base, null);
  if (!base) { $('#main').innerHTML = '<div class="wrap"><p class="empty">Мазмұнды жүктеу мүмкін болмады. Бетті жаңартып көріңіз.</p></div>'; return; }
  ls.set(K.base, base);
  PUB = base;
  ADMIN = SB ? !!ls.get(K.sess, null) : sessionStorage.getItem(K.admin) === '1';
  const w = ADMIN ? ls.get(K.work, null) : null;
  C = w || clone(base);
  dirty = !!w;
  normalize();
  renderChrome();
  route();
  if (SB && ADMIN && dirty) scheduleSave();
}
function normalize() {
  C.sections = C.sections || []; C.docs = C.docs || []; C.events = C.events || []; C.photos = C.photos || []; C.issues = C.issues || []; C.articles = C.articles || []; C.places = C.places || {}; C.site = C.site || {};
}
function changed() {
  dirty = true; ls.set(K.work, C); if (SB) scheduleSave(); else renderChrome(false);
}
const sec = type => C.sections.find(s => s.type === type);
const docById = id => C.docs.find(d => d.id === id);
const evById = id => C.events.find(e => e.id === id);
const phById = id => C.photos.find(p => p.id === id);
const visibleSections = () => C.sections.filter(s => ADMIN || !s.hidden);
const pubIssues = () => C.issues.filter(i => i.status === 'published').sort((a, b) => String(b.published).localeCompare(String(a.published)));

/* ---------- chrome ---------- */
function renderChrome(nav = true) {
  $('#siteTitle').textContent = C.site.title || 'BASPA AI';
  $('#siteTag').textContent = C.site.tagline || '';
  document.title = (C.site.title || 'BASPA AI') + ' — ' + (C.site.tagline || '');
  const who = $('#who');
  who.innerHTML = ADMIN
    ? `<span class="tag">Админ</span><a class="btn sm" href="#admin">Басқару панелі</a><button class="btn ghost sm" id="setBtn" type="button">Баптаулар</button><button class="btn sm" id="outBtn" type="button">Шығу</button>`
    : `<button class="btn login" id="loginBtn" type="button">Кіру</button>`;
  const bar = $('#adminbar');
  bar.hidden = !ADMIN;
  if (ADMIN) {
    if (SB) bar.innerHTML = `<b>Әкімші режимі</b>
      <span id="savest"></span>
      <button class="btn sm" type="button" data-a="saveNow">Қазір сақтау</button>
      <button class="btn ghost sm" type="button" data-a="addSection">+ Бөлім қосу</button>
      <button class="btn ghost sm" type="button" data-a="newIssue">+ Жаңа газет</button>
      <button class="btn ghost sm" type="button" data-a="newPost">+ Жаңа мақала</button>
      <button class="btn ghost sm" type="button" data-a="export">JSON көшірмесі</button>`;
    else bar.innerHTML = `<b>Әкімші режимі</b>
      <span class="${dirty ? 'dirty' : 'muted'}">${dirty ? 'Жарияланбаған өзгерістер бар' : 'Барлық өзгеріс сайтта'}</span>
      <button class="btn sm" type="button" data-a="publish" ${dirty ? '' : 'disabled'}>Сайтқа жариялау</button>
      <button class="btn ghost sm" type="button" data-a="addSection">+ Бөлім қосу</button>
      <button class="btn ghost sm" type="button" data-a="newIssue">+ Жаңа газет</button>
      <button class="btn ghost sm" type="button" data-a="export">JSON көшірмесі</button>
      ${dirty ? '<button class="btn danger sm" type="button" data-a="discard">Өзгерістерді болдырмау</button>' : ''}`;
  }
  if (SB) paintSave();
  if (nav) renderNav();
}
function renderNav() {
  const cur = location.hash.slice(1);
  const n = visibleSections();
  $('#nav').innerHTML = `<a href="#" class="${cur ? '' : 'on'}"><span class="num">⌂</span>Басты бет</a>` +
    n.map((s, i) => `<a href="#${esc(s.id)}" class="${cur === s.id || cur.startsWith(s.id + '-') || (s.type === 'library' && cur.startsWith('issue-')) || (s.type === 'studio' && (cur.startsWith('article-') || cur.startsWith('edit-') || cur.startsWith('build-') || cur.startsWith('post-'))) ? 'on' : ''}"><span class="num">${i + 1}</span>${esc(s.title)}${s.hidden ? ' (жасырын)' : ''}</a>`).join('');
  const on = $('#nav a.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/* ---------- router ---------- */
function route() {
  if (!C) return;
  if ($('#rte') && postId) { const a = postById(postId); if (a) a.body = clean($('#rte').innerHTML); }
  const h = decodeURIComponent(location.hash.slice(1));
  renderNav();
  const m = $('#main');
  let html;
  if (!h) html = viewHome();
  else if (h.startsWith('issue-')) html = viewIssue(h.slice(6));
  else if (h.startsWith('article-')) html = viewArticle(h.slice(8));
  else if (h.startsWith('edit-')) html = ADMIN ? viewEditor(h.slice(5)) : viewDenied();
  else if (h.startsWith('build-')) { const nid = h.slice(6); if (nid !== bId) { hist = []; fut = []; bSel = null; } html = ADMIN ? viewBuilder(nid) : viewDenied(); }
  else if (h.startsWith('post-edit-')) html = ADMIN ? viewPostEdit(h.slice(10)) : viewDenied();
  else if (h.startsWith('post-')) html = viewPost(h.slice(5));
  else if (h === 'admin') html = ADMIN ? viewAdmin() : viewDenied();
  else {
    const s = C.sections.find(x => x.id === h);
    if (!s || (s.hidden && !ADMIN)) html = `<div class="wrap"><p class="empty">Бөлім табылмады. <a href="#">Басты бетке</a></p></div>`;
    else html = ({ archive: viewArchive, timeline: viewTimeline, analysis: viewAnalysis, photos: viewPhotos, studio: viewStudio, library: viewLibrary, custom: viewCustom })[s.type](s);
  }
  m.innerHTML = html;
  after(h);
}
window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
function viewDenied() { return `<div class="wrap"><p class="empty">Бұл бет тек әкімшіге арналған. Жоғарғы оң жақтағы «Кіру» батырмасын басыңыз.</p></div>`; }

function sectionHead(s, img) {
  const idx = visibleSections().indexOf(s) + 1;
  return `<div class="shead"><div>
    <div class="ribbon"><span class="num">${idx}</span>«${esc(s.ribbon || s.title)}»</div>
    <h1>${esc(s.title)}</h1>
    <p class="lead">${esc(s.intro)}</p>
    ${s.action ? `<div class="act"><b>Зерттеу әрекеті:</b><span>${esc(s.action)}</span></div>` : ''}
    ${ADMIN ? `<div class="adm"><button class="btn ghost sm" data-a="editSection" data-id="${esc(s.id)}">Бөлімді өңдеу</button>${s.type === 'custom' ? `<button class="btn danger sm" data-a="delSection" data-id="${esc(s.id)}">Бөлімді жою</button>` : ''}</div>` : ''}
  </div>${img ? `<div>${img}</div>` : ''}</div>`;
}

/* ---------- home ---------- */
function viewHome() {
  const iss = pubIssues()[0];
  const ss = visibleSections();
  const ph = iss ? (iss.photos || []).map(phById).filter(Boolean).slice(0, 2) : [];
  return `<div class="wrap">
  <section class="hero">
    <figure class="ph"><img src="img/real/alash-trio.jpg" alt="Ә. Бөкейхан, А. Байтұрсынұлы, М. Дулатұлы"><figcaption>Ә. Бөкейхан, А. Байтұрсынұлы, М. Дулатұлы</figcaption></figure>
    <div class="scroll-title"><h1>${esc(C.site.title)}: ${esc(C.site.tagline)}</h1><p>${esc(C.site.motto)}</p></div>
    <figure class="ph"><img src="img/real/alash-letterhead.jpg" alt="Алашорда бланкісі, 1918 жыл"><figcaption>Алашорда бланкісі, 1918 ж.</figcaption></figure>
  </section>
  <section class="home2">
    <div>
      <h2>Платформа туралы</h2>
      <p>${esc(C.site.about)}</p>
      <div class="band"><h2>Оқушының жұмыс алгоритмі</h2></div>
      <div class="algo">
        <div><b>1</b>Тарихи деректі табады және архивке жүктейді.</div>
        <div><b>2</b>Мәтінді оқып, транскрипциялайды, көне сөздерді түсіндіреді.</div>
        <div><b>3</b>Деректің тарихи контекстін зерттеп, басқа материалдармен салыстырады.</div>
        <div><b>4</b>Мақала, сұхбат, фотохроника және инфографика әзірлейді.</div>
        <div><b>5</b>Интерактивті цифрлық газет шығарып, жариялайды.</div>
      </div>
    </div>
    ${iss ? `<a class="front" href="#issue-${esc(iss.id)}" aria-label="Соңғы басылымды ашу">
      <div class="fm">${esc(iss.name)}</div>
      <div class="fl"><span>№${esc(iss.no)} (арнайы оқу басылымы)</span><span>${esc(iss.period)}</span></div>
      <h3>${esc(iss.headline)}</h3>
      <div class="fi">${ph.map(p => `<img src="${esc(safeSrc(p.src))}" alt="${esc(p.title)}">`).join('')}</div>
      <p class="small">${esc(iss.lead)}</p><div class="lines"></div>
      <p class="small muted">Соңғы басылым · ашу үшін басыңыз</p>
    </a>` : `<div class="empty">Әзірге жарияланған газет жоқ.</div>`}
  </section>
  <div class="band"><h2>Платформа бөлімдері</h2></div>
  <section class="secs">${ss.map((s, i) => `<a class="sec sheet" href="#${esc(s.id)}">
      <div class="ribbon"><span class="num">${i + 1}</span>«${esc(s.ribbon || s.title)}»</div>
      <h3>${esc(s.title)}</h3><p class="small">${esc(s.intro)}</p>
      ${s.action ? `<div class="act small"><b>Зерттеу әрекеті:</b><span>${esc(s.action)}</span></div>` : ''}
    </a>`).join('')}</section>
  </div>`;
}

/* ---------- 1. archive ---------- */
let arch = { q: '', kind: '', cmp: [] };
function viewArchive(s) {
  const kinds = [...new Set(C.docs.map(d => d.kind).filter(Boolean))];
  return `<div class="wrap">${sectionHead(s, '<img src="img/real/alash-letter-1918.jpg" alt="Алашорданың ресми хаты, 1918 жыл" class="tilt">')}
  <div class="tools">
    <label>Іздеу<input type="search" id="aq" value="${esc(arch.q)}" placeholder="Атауы, авторы, мәтіні…"></label>
    <label>Деректің түрі<select id="ak"><option value="">Барлығы</option>${kinds.map(k => `<option ${k === arch.kind ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></label>
    ${ADMIN ? '<button class="btn" data-a="addDoc">+ Дерек қосу</button>' : ''}
  </div>
  <p class="small muted">Екі деректі салыстыру үшін карточкадағы «Салыстыру» белгісін қойыңыз.</p>
  <div class="grid" id="docs"></div>
  <div id="cmp"></div></div>`;
}
function renderDocs() {
  const q = arch.q.toLowerCase();
  const list = C.docs.filter(d => (!arch.kind || d.kind === arch.kind) && (!q || [d.title, d.author, d.text, d.origin].join(' ').toLowerCase().includes(q))).sort((a, b) => (a.year || 0) - (b.year || 0));
  $('#docs').innerHTML = list.length ? list.map(d => `<article class="doc sheet" data-doc="${esc(d.id)}" tabindex="0">
    <span class="yr">${esc(d.year)}</span>
    <span class="pill">${esc(d.kind)}</span>
    <h3>${esc(d.title)}</h3>
    ${safeSrc(d.img) ? `<img class="dimg" src="${esc(safeSrc(d.img))}" alt="" loading="lazy">` : ''}
    <p class="small muted">${esc(d.author)}</p>
    <p class="ex">${esc(d.text)}</p>
    <label class="cmp" onclick="event.stopPropagation()"><input type="checkbox" data-cmp="${esc(d.id)}" ${arch.cmp.includes(d.id) ? 'checked' : ''}> Салыстыру</label>
    ${ADMIN ? `<div class="adm" onclick="event.stopPropagation()"><button class="btn ghost sm" data-a="editDoc" data-id="${esc(d.id)}">Өңдеу</button><button class="btn danger sm" data-a="delDoc" data-id="${esc(d.id)}">Жою</button></div>` : ''}
  </article>`).join('') : '<p class="empty">Сұранысқа сай дерек табылмады.</p>';
  renderCmp();
}
function renderCmp() {
  const ds = arch.cmp.map(docById).filter(Boolean);
  if (ds.length < 2) { $('#cmp').innerHTML = ds.length ? '<p class="small muted">Тағы бір деректі таңдаңыз.</p>' : ''; return; }
  const rows = [['Жылы', 'date'], ['Түрі', 'kind'], ['Авторы', 'author'], ['Шыққан жері', 'origin'], ['Негізгі идея', 'idea'], ['Авторлық ұстаным', 'stance'], ['Тарихи маңызы', 'sig']];
  $('#cmp').innerHTML = `<div class="band"><h2>Деректерді салыстыру</h2></div><div class="sheet" style="overflow-x:auto"><table class="cmpt"><thead><tr><th>Белгі</th>${ds.map(d => `<th>${esc(d.title)}</th>`).join('')}</tr></thead><tbody>${rows.map(([l, k]) => `<tr><th>${l}</th>${ds.map(d => `<td>${esc(d[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <p class="small" style="margin-top:10px"><b>Ойлан:</b> Деректердің ортақ белгісі қандай? Қайсысы сенімдірек және неліктен?</p></div>`;
}
function docModal(id) {
  const d = docById(id); if (!d) return;
  const ev = C.events.filter(e => e.doc === d.id);
  openModal(`<span class="pill">${esc(d.kind)}</span>
    <h2>${esc(d.title)}</h2>
    <dl class="kv"><dt>Уақыты</dt><dd>${esc(d.date)}</dd><dt>Авторы</dt><dd>${esc(d.author)}</dd><dt>Шыққан жері</dt><dd>${esc(d.origin)}</dd><dt>Мәтін түрі</dt><dd>${d.type === 'quote' ? 'Түпнұсқадан үзінді' : 'Мазмұны (қысқаша баяндау)'}</dd></dl>
    ${safeSrc(d.img) ? `<img src="${esc(safeSrc(d.img))}" alt="${esc(d.title)}" style="margin:10px 0;filter:sepia(.3)">` : ''}
    <div class="${d.type === 'quote' ? 'quote' : 'summary'}">${esc(d.text)}</div>
    <p><b>Тарихи түсіндірме.</b> ${esc(d.outside)}</p>
    ${(d.glossary || []).length ? `<h3>Сөздік</h3><ul class="gl">${d.glossary.map(g => `<li><b>${esc(g[0])}</b> — ${esc(g[1])}</li>`).join('')}</ul>` : ''}
    ${ev.length ? `<p class="small">Хронологияда: ${ev.map(e => `<a href="#${esc(sec('timeline')?.id || 'timeline')}" data-goev="${esc(e.id)}">${esc(e.date)} — ${esc(e.title)}</a>`).join(', ')}</p>` : ''}
    <div class="row"><a class="btn" href="#${esc(sec('analysis')?.id || 'analysis')}" data-godoc="${esc(d.id)}">«Дерек сөйлейді» бөлімінде талдау</a></div>`);
}

/* ---------- 2. timeline ---------- */
let tlActive = null;
const evSorted = () => C.events.slice().sort((a, b) => (parseInt(a.year) || 0) - (parseInt(b.year) || 0) || String(a.date).localeCompare(String(b.date)));
function viewTimeline(s) {
  const ev = evSorted();
  if (!tlActive || !evById(tlActive)) tlActive = ev[0]?.id;
  return `<div class="wrap">${sectionHead(s)}
  ${ADMIN ? '<div class="tools"><button class="btn" data-a="addEvent">+ Оқиға қосу</button></div>' : ''}
  ${ev.length ? `<div class="tlwrap">
    <div><div id="wheel"></div><p class="small muted" style="text-align:center">Дөңгелектің бөлігін басып, оқиғаны таңдаңыз.</p></div>
    <div><div class="sheet evcard" id="evcard"></div></div>
  </div>
  <div class="band"><h2>Оқиғалар картасы</h2></div>
  <div class="sheet"><div id="map"></div><p class="small muted">Схемалық карта (масштабсыз): қалалардың орны шамамен көрсетілген. Нүктені басыңыз.</p></div>
  <div class="band"><h2>Хронология кестесі</h2></div>
  <ol class="steps sheet" id="steps"></ol>` : '<p class="empty">Оқиғалар әлі қосылмаған.</p>'}
  </div>`;
}
function polar(cx, cy, r, deg) { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }
function renderTimeline() {
  const ev = evSorted(); if (!ev.length) return;
  const n = ev.length, step = 360 / n, R = 200, c = 210;
  $('#wheel').innerHTML = `<svg class="wheel" viewBox="0 0 420 420" role="img" aria-label="Уақыт дөңгелегі">${ev.map((e, i) => {
    const a0 = i * step, a1 = a0 + step, [x0, y0] = polar(c, c, R, a0), [x1, y1] = polar(c, c, R, a1), [tx, ty] = polar(c, c, 140, a0 + step / 2), on = e.id === tlActive;
    return `<path class="${on ? 'on' : ''}" data-ev="${esc(e.id)}" tabindex="0" role="button" aria-label="${esc(e.date + ' ' + e.title)}" d="M${c},${c} L${x0.toFixed(1)},${y0.toFixed(1)} A${R},${R} 0 ${step > 180 ? 1 : 0} 1 ${x1.toFixed(1)},${y1.toFixed(1)} Z"/><text class="${on ? 'on' : ''}" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}">${esc(e.year)}</text>`;
  }).join('')}<circle class="hub" cx="${c}" cy="${c}" r="62"/><text class="hubt" x="${c}" y="${c - 10}">Уақыт</text><text class="hubt" x="${c}" y="${c + 12}">дөңгелегі</text></svg>`;
  const e = evById(tlActive), d = e && docById(e.doc), p = e && C.places[e.place];
  $('#evcard').innerHTML = e ? `<span class="pill">${esc(e.date)}</span>${p ? ` <span class="pill">${esc(p.name)}</span>` : ''}
    <h3>${esc(e.title)}</h3><p>${esc(e.text)}</p>
    <div class="ce"><div><b>Себебі</b>${esc(e.cause)}</div><span aria-hidden="true">→</span><div><b>Салдары</b>${esc(e.effect)}</div></div>
    ${d ? `<p class="small">Байланысты дерек: <a href="#" data-opendoc="${esc(d.id)}">${esc(d.title)}</a></p>` : ''}
    <div class="row"><button class="btn ghost sm" data-evstep="-1">← Алдыңғы</button><button class="btn ghost sm" data-evstep="1">Келесі →</button></div>
    ${ADMIN ? `<div class="adm"><button class="btn ghost sm" data-a="editEvent" data-id="${esc(e.id)}">Өңдеу</button><button class="btn danger sm" data-a="delEvent" data-id="${esc(e.id)}">Жою</button></div>` : ''}` : '';
  $('#map').innerHTML = mapSVG(ev, e);
  $('#steps').innerHTML = ev.map(x => `<li class="${x.id === tlActive ? 'on' : ''}" data-ev="${esc(x.id)}" tabindex="0"><b>${esc(x.year)}</b><div><strong>${esc(x.title)}</strong><br><span class="small muted">${esc(x.date)}${C.places[x.place] ? ' · ' + esc(C.places[x.place].name) : ''}</span></div></li>`).join('');
}
const KZ = [[46.6,48.5],[47.4,50.4],[48.7,50.6],[50.8,51.6],[52.3,51.8],[54.5,51],[55.7,50.6],[57.5,50.9],[58.9,51.1],[60,50.8],[61.5,51.3],[60.9,52.6],[61,53.6],[62.1,54],[65.2,54.6],[68.2,54.9],[69.2,55.4],[70.8,55.3],[71.2,54.1],[73.4,53.9],[76.6,54],[76.9,53.3],[78.9,52.6],[80,51.1],[82,50.8],[83.4,51],[85,50],[86.8,49.8],[87.3,49.1],[86.6,48.5],[85.5,47.1],[83,47.2],[82.5,45.6],[80,45.1],[80.3,44],[80.6,42.2],[79,42.8],[76,42.9],[74,43.2],[71,42.8],[70,42],[68.4,40.7],[66.5,42],[66,43],[64,43.6],[61,44.4],[58.6,45.6],[56,45],[56,41.3],[54,42],[52.7,42.6],[51.3,43.2],[50.3,44.6],[51,45.3],[53,45.3],[53,46.8],[51.2,47],[49.2,46.4],[47,47.4]];
function mapSVG(ev, act) {
  const W = 760, H = 420, px = lon => ((lon - 44) / (90 - 44) * W), py = lat => ((57.5 - lat) / (57.5 - 39.5) * H);
  const used = {}; ev.forEach(e => { if (C.places[e.place]) (used[e.place] = used[e.place] || []).push(e); });
  const land = KZ.map(([a, b], i) => (i ? 'L' : 'M') + px(a).toFixed(1) + ',' + py(b).toFixed(1)).join('') + 'Z';
  return `<svg class="map" viewBox="0 0 ${W} ${H}" role="img" aria-label="Оқиғалар картасы"><path class="land" d="${land}"/>
  <text x="14" y="26" style="font-weight:400">← Петербург, Мәскеу</text>
  ${Object.entries(used).map(([k, es]) => { const p = C.places[k], x = px(p.lon), y = py(p.lat), on = act && act.place === k;
    return `<g><circle class="${on ? 'on' : ''}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8" data-ev="${esc(es[0].id)}" tabindex="0" role="button" aria-label="${esc(p.name)}"/><text class="${on ? 'on' : ''}" x="${(x + 12).toFixed(1)}" y="${(y - 8).toFixed(1)}">${esc(p.name)} · ${esc([...new Set(es.map(e => e.year))].join(', '))}</text></g>`; }).join('')}
  </svg>`;
}

/* ---------- 3. analysis ---------- */
let anDoc = null, anOpen = false;
function viewAnalysis(s) {
  const ds = C.docs.slice().sort((a, b) => (a.year || 0) - (b.year || 0));
  if (!anDoc || !docById(anDoc)) anDoc = ds[0]?.id;
  return `<div class="wrap">${sectionHead(s)}
  ${ds.length ? `<div class="dtabs" role="tablist">${ds.map(d => `<button role="tab" class="${d.id === anDoc ? 'on' : ''}" data-an="${esc(d.id)}">${esc(d.year)} · ${esc(d.title)}</button>`).join('')}</div>
  <div id="book"></div>` : '<p class="empty">Архивте дерек жоқ.</p>'}</div>`;
}
function renderBook() {
  const d = docById(anDoc); if (!d) return;
  const notes = ls.get(K.notes, {})[d.id] || {};
  $('#book').innerHTML = `<div class="book ${anOpen ? '' : 'shut'}">
    <div class="cover">
      <span class="pill">${esc(d.date)} · ${esc(d.kind)}</span>
      <h3>${esc(d.title)}</h3>
      ${safeSrc(d.img) ? `<img src="${esc(safeSrc(d.img))}" alt="${esc(d.title)}" class="cvimg" data-zoom>` : ''}
      <p>${esc(d.outside)}</p>
      <p class="small muted">Авторы: ${esc(d.author)}</p>
      <button class="btn" data-book>${anOpen ? 'Терезені жабу' : 'Деректі ашу'}</button>
    </div>
    <div class="inner" ${anOpen ? '' : 'aria-hidden="true"'}>
      <div class="pb-h">${d.type === 'quote' ? 'Түпнұсқадан үзінді' : 'Деректің мазмұны'} · ${esc(d.origin)}</div>
      <div class="${d.type === 'quote' ? 'quote' : 'summary'}">${esc(d.text)}</div>
      ${(d.glossary || []).length ? `<ul class="gl">${d.glossary.map(g => `<li><b>${esc(g[0])}</b> — ${esc(g[1])}</li>`).join('')}</ul>` : ''}
      <h3>Талдау</h3>
      <p class="small muted">Алдымен өзіңіз ойланыңыз, содан кейін үлгі талдауды ашып салыстырыңыз.</p>
      <div class="checks">
        <details><summary>Авторлық ұстаным</summary>${esc(d.stance)}</details>
        <details><summary>Негізгі идея</summary>${esc(d.idea)}</details>
        <details><summary>Тарихи маңызы</summary>${esc(d.sig)}</details>
      </div>
    </div>
  </div>
  ${(d.questions || []).length ? `<div class="band"><h2>Зерттеу сұрақтары</h2></div><ol class="sheet" style="padding-left:40px">${d.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ol>` : ''}
  <div class="band"><h2>Менің талдауым</h2></div>
  <div class="sheet">
    <p class="small muted">Жазбаларыңыз осы құрылғыда ғана сақталады.</p>
    <div class="ws">
      <label>Транскрипция / қазіргі жазуға келтіру<textarea data-note="tr">${esc(notes.tr)}</textarea></label>
      <label>Авторлық ұстаным<textarea data-note="stance">${esc(notes.stance)}</textarea></label>
      <label>Негізгі идея<textarea data-note="idea">${esc(notes.idea)}</textarea></label>
      <label>Тарихи маңызы<textarea data-note="sig">${esc(notes.sig)}</textarea></label>
      <label>Дәлел (деректен үзінді)<textarea data-note="evidence">${esc(notes.evidence)}</textarea></label>
      <label>Басқа деректермен салыстыру<textarea data-note="cmp">${esc(notes.cmp)}</textarea></label>
    </div>
    <div class="row"><button class="btn ghost sm" data-copynotes>Талдауды көшіру</button>${ADMIN ? `<button class="btn ghost sm" data-a="editDoc" data-id="${esc(d.id)}">Деректі өңдеу</button>` : ''}</div>
  </div>`;
}

/* ---------- 4. photos ---------- */
function viewPhotos(s) {
  return `<div class="wrap">${sectionHead(s)}
  ${ADMIN ? '<div class="tools"><button class="btn" data-a="addPhoto">+ Сурет қосу</button></div>' : ''}
  ${C.photos.some(p => p.ill) ? '<p class="small muted">«Көркем иллюстрация» белгісі бар суреттер — тарихи фото емес, дизайн үлгісінен алынған бейнелер. Оларды нақты архив фотоларымен ауыстыруға болады.</p>' : ''}
  <div class="gal">${C.photos.map(p => `<figure class="frame" data-ph="${esc(p.id)}" tabindex="0" style="margin:0">
    <img src="${esc(safeSrc(p.src))}" alt="${esc(p.title)}" loading="lazy">
    <p>${esc(p.title)}</p><span class="small muted">${esc(p.period)}</span> ${p.ill ? '<span class="pill ill">Көркем иллюстрация</span>' : ''}
    ${ADMIN ? `<div class="adm" onclick="event.stopPropagation()"><button class="btn ghost sm" data-a="editPhoto" data-id="${esc(p.id)}">Өңдеу</button><button class="btn danger sm" data-a="delPhoto" data-id="${esc(p.id)}">Жою</button></div>` : ''}
  </figure>`).join('') || '<p class="empty">Суреттер әлі жоқ.</p>'}</div></div>`;
}
function photoModal(id) {
  const i = C.photos.findIndex(p => p.id === id); if (i < 0) return;
  const p = C.photos[i], prev = C.photos[(i - 1 + C.photos.length) % C.photos.length], next = C.photos[(i + 1) % C.photos.length];
  openModal(`<div class="lb"><div><img src="${esc(safeSrc(p.src))}" alt="${esc(p.title)}"></div><div>
    ${p.ill ? '<span class="pill ill">Көркем иллюстрация</span>' : '<span class="pill">Тарихи фото</span>'}
    <h2>${esc(p.title)}</h2>
    <h3>Деректік сипаттама</h3>
    <dl class="kv"><dt>Не бейнеленген</dt><dd>${esc(p.what)}</dd><dt>Уақыты</dt><dd>${esc(p.period)}</dd><dt>Орны</dt><dd>${esc(p.place)}</dd><dt>Дереккөз</dt><dd>${esc(p.source)}</dd></dl>
    ${p.question ? `<p><b>Талдау сұрағы:</b> ${esc(p.question)}</p>` : ''}
    <div class="row"><button class="btn ghost sm" data-ph="${esc(prev.id)}">← Алдыңғы</button><button class="btn ghost sm" data-ph="${esc(next.id)}">Келесі →</button></div>
  </div></div>`);
}

/* ---------- 5. studio ---------- */
function viewStudio(s) {
  const iss = pubIssues();
  const drafts = ADMIN ? C.issues.filter(i => i.status !== 'published') : [];
  return `<div class="wrap">${sectionHead(s)}
  ${ADMIN ? `<div class="band"><h2>Газет конструкторы</h2></div>
    <p>Дайын шаблонды таңдап, блоктарды толтырыңыз. Газет алдымен жоба ретінде сақталады, «Басылымдар қорына жариялау» батырмасынан кейін бәріне көрінеді.</p>
    <div class="tpls">${TPL.map(t => `<button class="tpl" data-newtpl="${t.id}">${tplMini(t)}<b>${esc(t.name)}</b><small>${esc(t.desc)}</small></button>`).join('')}</div>
    ${drafts.length ? `<h3 style="margin-top:18px">Жобалар</h3><div class="grid">${drafts.map(d => `<div class="sheet"><b>${esc(d.headline || 'Атаусыз газет')}</b><p class="small muted">${esc(d.name)} · №${esc(d.no)} · ${esc(TPL.find(t => t.id === d.tpl)?.name)}</p><div class="adm"><a class="btn sm" href="#build-${esc(d.id)}">Жалғастыру</a><button class="btn danger sm" data-a="delIssue" data-id="${esc(d.id)}">Жою</button></div></div>`).join('')}</div>` : ''}` : ''}
  <div class="band"><h2>Авторлық мақалалар</h2></div>
  ${ADMIN ? '<div class="tools"><button class="btn" data-a="newPost">+ Жаңа мақала</button></div>' : ''}
  ${(ADMIN ? C.articles : pubPosts()).length || iss.length ? `<div class="grid">${(ADMIN ? C.articles : pubPosts()).map(a => `<div class="sheet sec"><a href="#post-${esc(a.id)}" style="text-decoration:none;color:inherit">
    ${safeSrc(a.cover) ? `<img src="${esc(safeSrc(a.cover))}" alt="" style="height:150px;width:100%;object-fit:cover;filter:sepia(.3);margin-bottom:8px">` : ''}
    <span class="pill">${esc(a.rubric || 'Мақала')}</span>${a.status !== 'published' ? ' <span class="pill ill">Жоба</span>' : ''}
    <h3>${esc(a.title || 'Атаусыз')}</h3><p class="small">${esc(a.lead)}</p>
    <p class="small muted">Авторы: ${esc(a.author)}${a.date ? ' · ' + esc(a.date) : ''}</p></a>
    ${ADMIN ? `<div class="adm"><a class="btn ghost sm" href="#post-edit-${esc(a.id)}">Өңдеу</a><button class="btn danger sm" data-a="delPost" data-id="${esc(a.id)}">Жою</button></div>` : ''}</div>`).join('')}${iss.map(i => `<a class="sheet sec" href="#article-${esc(i.id)}">
    <span class="pill">${esc(i.name)} · №${esc(i.no)}</span>
    <h3>${esc(i.headline)}</h3><p class="small">${esc(i.lead)}</p>
    <p class="small muted">Авторы: ${esc(i.author)}${i.school ? ', ' + esc(i.school) : ''}</p>
    ${i.editor?.question ? `<p class="small"><b>Зерттеу сұрағы:</b> ${esc(i.editor.question)}</p>` : ''}
  </a>`).join('')}</div>` : '<p class="empty">Әзірге жарияланған мақала жоқ.</p>'}</div>`;
}
function tplMini(t) {
  const rows = t.areas.match(/"[^"]+"/g).map(r => r.replace(/"/g, ''));
  return `<div class="mini" style="grid-template-columns:${t.cols};grid-template-areas:${esc(t.areas)}">${t.order.map(k => `<i style="grid-area:${k};background:${BLOCK[k][1]}">${BLOCK[k][0]}</i>`).join('')}</div>`;
}
function viewArticle(id) {
  const i = C.issues.find(x => x.id === id && (x.status === 'published' || ADMIN));
  if (!i) return `<div class="wrap"><p class="empty">Мақала табылмады.</p></div>`;
  const ed = i.editor || {};
  return `<div class="wrap"><article class="art sheet">
    <div class="pb-h">${esc(i.name)} · №${esc(i.no)} · ${esc(i.period)}</div>
    <h1>${esc(i.headline)}</h1>
    <div class="meta">Авторы: ${esc(i.author)}${i.school ? ' · ' + esc(i.school) : ''} · ${esc(i.published)}</div>
    <p class="ld" style="font-weight:700">${esc(i.lead)}</p>${paras(i.body)}
    ${interviewHTML(i)}
    ${ed.question || ed.args || ed.sources || ed.conclusion ? `<div class="band"><h2>Редактордың жазбасы</h2></div><dl class="kv">
      ${ed.question ? `<dt>Зерттеу сұрағы</dt><dd>${esc(ed.question)}</dd>` : ''}
      ${ed.args ? `<dt>Негізгі дәлелдер</dt><dd style="white-space:pre-line">${esc(ed.args)}</dd>` : ''}
      ${ed.sources ? `<dt>Деректер тізімі</dt><dd style="white-space:pre-line">${esc(ed.sources)}</dd>` : ''}
      ${ed.conclusion ? `<dt>Авторлық қорытынды</dt><dd>${esc(ed.conclusion)}</dd>` : ''}</dl>` : ''}
    <div class="row"><a class="btn" href="#issue-${esc(i.id)}">Толық газетті ашу</a><a class="btn ghost" href="#${esc(sec('studio')?.id || 'studio')}">← Мақалалар</a></div>
  </article></div>`;
}
function interviewHTML(i) {
  const qa = (i.interview?.qa || []).filter(x => x.q || x.a);
  if (!qa.length) return '';
  return `<div class="iv"><div class="pb-h">Сұхбат${i.interview.person ? ' · ' + esc(i.interview.person) : ''}</div>${qa.map(x => `<p><b>— ${esc(x.q)}</b><br>— ${esc(x.a)}</p>`).join('')}</div>`;
}

/* ---------- editor (constructor) ---------- */
let edId = null, pvTimer = null;
function blankIssue(tpl) {
  const n = C.issues.filter(i => i.status === 'published').length + 1;
  return { id: 'i' + uid(), status: 'draft', tpl, name: 'Тарихи газета', no: String(n), period: '', published: '', author: '', school: '',
    headline: '', lead: '', body: '', doc: '', analysis: { stance: '', idea: '', sig: '', evidence: '' }, events: [], photos: [],
    facts: [{ n: '', label: '' }, { n: '', label: '' }, { n: '', label: '' }],
    interview: { person: '', qa: [{ q: '', a: '' }, { q: '', a: '' }, { q: '', a: '' }] },
    editor: { question: '', args: '', sources: '', conclusion: '' } };
}
function viewEditor(id) {
  const i = C.issues.find(x => x.id === id);
  if (!i) return `<div class="wrap"><p class="empty">Газет табылмады.</p></div>`;
  edId = id;
  while ((i.facts = i.facts || []).length < 3) i.facts.push({ n: '', label: '' });
  i.interview = i.interview || { person: '', qa: [] }; while (i.interview.qa.length < 3) i.interview.qa.push({ q: '', a: '' });
  i.analysis = i.analysis || {}; i.editor = i.editor || {};
  const f = (k, l, v, ta, ph) => `<label>${l}${ta ? `<textarea data-k="${k}" placeholder="${esc(ph || '')}">${esc(v)}</textarea>` : `<input type="text" data-k="${k}" value="${esc(v)}" placeholder="${esc(ph || '')}">`}</label>`;
  return `<div class="wrap">
  <div class="row" style="justify-content:space-between;margin-bottom:12px"><div><div class="pb-h">Редакторлық шеберхана · газет конструкторы</div><h1>${i.status === 'published' ? 'Басылымды өңдеу' : 'Жаңа газет'}</h1></div>
  <div class="row"><a class="btn ghost" href="#build-${esc(i.id)}">Визуалды редакторға өту</a><button class="btn" data-a="pubIssue">${i.status === 'published' ? 'Өзгерістерді сақтау' : 'Басылымдар қорына жариялау'}</button><a class="btn ghost" href="#${esc(sec('studio')?.id || 'studio')}">Жабу</a></div></div>
  <div class="studio"><div>
    <fieldset class="fs"><legend>1. Шаблон</legend><div class="tpls">${TPL.map(t => `<button class="tpl ${t.id === i.tpl ? 'on' : ''}" data-settpl="${t.id}">${tplMini(t)}<b>${esc(t.name)}</b></button>`).join('')}</div></fieldset>
    <fieldset class="fs"><legend>2. Газет бас тақтасы</legend>
      ${f('name', 'Газет атауы', i.name)}
      <div class="two">${f('no', 'Нөмірі', i.no)}${f('period', 'Кезеңі', i.period, false, 'мысалы: 1910-жылдар')}</div>
      <div class="two">${f('author', 'Авторы / редакция', i.author)}${f('school', 'Мектеп, сынып', i.school)}</div>
    </fieldset>
    <fieldset class="fs"><legend>3. Бас мақала</legend>
      ${C.articles.length ? `<label>Дайын мақаладан толтыру<select id="fromPost"><option value="">— таңдаңыз —</option>${C.articles.map(a => `<option value="${esc(a.id)}">${esc(a.title || 'Атаусыз')}</option>`).join('')}</select></label>` : ''}
      ${f('headline', 'Тақырыбы', i.headline)}
      ${f('lead', 'Лид (қысқаша кіріспе)', i.lead, true)}
      ${f('body', 'Мақала мәтіні (абзацтарды бос жолмен бөліңіз)', i.body, true)}
      <p class="small muted">Сұхбат (міндетті емес)</p>
      ${f('interview.person', 'Сұхбат берген адам', i.interview.person, false, 'мысалы: тарихшы, мұражай қызметкері')}
      ${i.interview.qa.map((x, n) => `<div class="two">${f(`interview.qa.${n}.q`, `${n + 1}-сұрақ`, x.q)}${f(`interview.qa.${n}.a`, 'Жауап', x.a)}</div>`).join('')}
    </fieldset>
    <fieldset class="fs"><legend>4. Дерек сөйлейді</legend>
      <label>Архивтен дерек<select data-k="doc"><option value="">— таңдалмаған —</option>${C.docs.map(d => `<option value="${esc(d.id)}" ${d.id === i.doc ? 'selected' : ''}>${esc(d.year)} · ${esc(d.title)}</option>`).join('')}</select></label>
      <div class="row" style="margin-bottom:10px"><button class="btn ghost sm" data-a="fillAnalysis">Үлгі талдауды қою</button></div>
      ${f('analysis.stance', 'Авторлық ұстаным', i.analysis.stance, true)}
      ${f('analysis.idea', 'Негізгі идея', i.analysis.idea, true)}
      ${f('analysis.sig', 'Тарихи маңызы', i.analysis.sig, true)}
      ${f('analysis.evidence', 'Дәлел', i.analysis.evidence, true)}
    </fieldset>
    <fieldset class="fs"><legend>5. Хронология және инфографика</legend>
      <div class="picks">${evSorted().map(e => `<label><input type="checkbox" data-pick="events" value="${esc(e.id)}" ${i.events.includes(e.id) ? 'checked' : ''}> ${esc(e.year)} · ${esc(e.title)}</label>`).join('')}</div>
      <p class="small muted" style="margin-top:10px">Негізгі сандар</p>
      ${i.facts.map((x, n) => `<div class="two">${f(`facts.${n}.n`, 'Сан', x.n)}${f(`facts.${n}.label`, 'Түсініктеме', x.label)}</div>`).join('')}
    </fieldset>
    <fieldset class="fs"><legend>6. Фотохроника</legend>
      <div class="picks">${C.photos.map(p => `<label><input type="checkbox" data-pick="photos" value="${esc(p.id)}" ${i.photos.includes(p.id) ? 'checked' : ''}><img src="${esc(safeSrc(p.src))}" alt="">${esc(p.title)}</label>`).join('')}</div>
      <p class="small muted">Жаңа суретті «Фотохроника» бөліміне қосыңыз.</p>
    </fieldset>
    <fieldset class="fs"><legend>7. Редактордың жазбасы</legend>
      ${f('editor.question', 'Зерттеу сұрағы', i.editor.question)}
      ${f('editor.args', 'Негізгі дәлелдер', i.editor.args, true)}
      ${f('editor.sources', 'Деректер тізімі', i.editor.sources, true)}
      <div class="row" style="margin:-4px 0 10px"><button class="btn ghost sm" data-a="fillSources">Таңдалған деректерден толтыру</button></div>
      ${f('editor.conclusion', 'Авторлық қорытынды', i.editor.conclusion, true)}
    </fieldset>
  </div>
  <div class="pv"><div class="pb-h">Алдын ала қарау</div><div id="pv"></div></div></div></div>`;
}
function setPath(o, path, v) { const k = path.split('.'); let t = o; for (let j = 0; j < k.length - 1; j++) t = t[k[j]]; t[k[k.length - 1]] = v; }
function renderPreview() { const i = C.issues.find(x => x.id === edId); if (i && $('#pv')) $('#pv').innerHTML = paperHTML(i); }

/* ---------- newspaper ---------- */
function paperHTML(i) {
  const t = TPL.find(x => x.id === i.tpl) || TPL[0];
  const d = docById(i.doc), ev = (i.events || []).map(evById).filter(Boolean).sort((a, b) => (parseInt(a.year) || 0) - (parseInt(b.year) || 0));
  const ph = (i.photos || []).map(phById).filter(Boolean), facts = (i.facts || []).filter(x => x.n || x.label), an = i.analysis || {}, ed = i.editor || {};
  const B = {
    a: `<section class="pa"><div class="pb-h">Бас мақала</div><h2>${esc(i.headline || 'Мақала тақырыбы')}</h2>${i.lead ? `<p class="ld">${esc(i.lead)}</p>` : ''}<div class="cols">${paras(i.body) || '<p class="muted">Мақала мәтіні осында болады.</p>'}</div>${interviewHTML(i)}<p class="by">Авторы: ${esc(i.author || '—')}${i.school ? ', ' + esc(i.school) : ''}</p></section>`,
    d: d ? `<section class="pd"><div class="pb-h">«Дерек сөйлейді»</div><div class="flap"><h3>${esc(d.title)}</h3><p class="small">${esc(d.date)} · ${esc(d.kind)}</p><p>${esc(d.outside)}</p><button class="btn sm" data-pdopen>Деректі ашу</button></div>
      <div class="open"><div class="${d.type === 'quote' ? 'quote' : 'summary'}">${esc(d.text)}</div><p class="small muted">${esc(d.author)} · ${esc(d.origin)}</p>
      <div class="checks">${an.stance ? `<details open><summary>Авторлық ұстаным</summary>${esc(an.stance)}</details>` : ''}${an.idea ? `<details><summary>Негізгі идея</summary>${esc(an.idea)}</details>` : ''}${an.sig ? `<details><summary>Тарихи маңызы</summary>${esc(an.sig)}</details>` : ''}${an.evidence ? `<details><summary>Дәлел</summary>${esc(an.evidence)}</details>` : ''}</div></div></section>` : '',
    t: (ev.length || facts.length) ? `<section class="ptl"><div class="pb-h">«Уақыт дөңгелегі»</div>${facts.length ? `<div class="facts">${facts.map(x => `<div><b>${esc(x.n)}</b><span>${esc(x.label)}</span></div>`).join('')}</div>` : ''}
      ${ev.length ? `<div class="pt-line">${ev.map((e, n) => { const l = ev.length === 1 ? 50 : 4 + n * 92 / (ev.length - 1); return `<button class="${n ? '' : 'on'}" style="left:${l}%" data-pt="${n}" aria-label="${esc(e.year + ' ' + e.title)}"></button><span style="left:${l}%">${esc(e.year)}</span>`; }).join('')}</div>
      <div class="pt-d">${ev.map((e, n) => `<div data-ptd="${n}" ${n ? 'hidden' : ''}><b>${esc(e.date)} — ${esc(e.title)}</b><p class="small" style="margin:4px 0 0">${esc(e.text)}</p></div>`).join('')}</div>` : ''}</section>` : '',
    p: ph.length ? `<section class="pp"><div class="pb-h">«Тарихи фотохроника»</div><div class="sc">${ph.map(p => `<figure><img src="${esc(safeSrc(p.src))}" alt="${esc(p.title)}" loading="lazy"><figcaption>${esc(p.title)}${p.period ? ', ' + esc(p.period) : ''}${p.ill ? ' (көркем иллюстрация)' : ''}</figcaption></figure>`).join('')}</div>${ph.length > 1 ? `<div class="row" style="margin-top:6px"><button class="btn ghost sm" data-pp="-1">←</button><button class="btn ghost sm" data-pp="1">→</button></div>` : ''}</section>` : '',
    e: (ed.question || ed.args || ed.sources || ed.conclusion) ? `<section class="pe"><div class="pb-h">«Редактордың жазбасы»</div>
      ${ed.question ? `<details open><summary>Зерттеу сұрағы</summary><div>${esc(ed.question)}</div></details>` : ''}
      ${ed.args ? `<details><summary>Негізгі дәлелдер</summary><div>${esc(ed.args)}</div></details>` : ''}
      ${ed.sources ? `<details><summary>Деректер тізімі</summary><div>${esc(ed.sources)}</div></details>` : ''}
      ${ed.conclusion ? `<details><summary>Авторлық қорытынды</summary><div>${esc(ed.conclusion)}</div></details>` : ''}</section>` : ''
  };
  const present = t.order.filter(k => B[k]);
  let areas = t.areas;
  ['a','d','t','p','e'].filter(k => !B[k]).forEach(k => {
    if (!areas.includes(k)) return;
    const sub = n => areas.replace(/"[^"]+"/g, row => '"' + row.slice(1, -1).split(' ').map(c => c === k ? n : c).join(' ') + '"');
    const pick = present.map(sub).find(areasOk);
    areas = pick || sub('.');
  });
  areas = areas.replace(/"[^"]+"/g, row => /^"(\. ?)+"$/.test(row) ? '' : row).replace(/\s+/g, ' ').trim();
  let cols = t.cols;
  if (!present.length || !areasOk(areas)) { areas = present.map(k => `"${k}"`).join(' ') || '"a"'; cols = '1fr'; }
  return `<div class="paper" style="--areas:${esc(areas)};--cols:${esc(cols)}">
    <header class="pm"><div class="pt"><span>№${esc(i.no)} (арнайы оқу басылымы)</span><span>${esc(i.period)}</span></div><h1>${esc(i.name || 'Газет')}</h1><div class="ps">${esc(C.site.title)} · ${esc(t.name)} шаблоны${i.published ? ' · ' + esc(i.published) : ''}</div></header>
    <div class="pg">${present.map(k => B[k]).join('')}</div>
    <div class="pfoot">Басылым «${esc(C.site.title)}» платформасының газет конструкторында жасалды.</div></div>`;
}
function areasOk(areas) {
  const g = (areas.match(/"[^"]+"/g) || []).map(r => r.slice(1, -1).trim().split(/\s+/));
  if (!g.length || g.some(r => r.length !== g[0].length)) return false;
  const names = new Set(g.flat().filter(x => x !== '.'));
  for (const n of names) {
    let r0 = 1e9, r1 = -1, c0 = 1e9, c1 = -1, cnt = 0;
    g.forEach((r, i) => r.forEach((c, j) => { if (c === n) { r0 = Math.min(r0, i); r1 = Math.max(r1, i); c0 = Math.min(c0, j); c1 = Math.max(c1, j); cnt++; } }));
    if (cnt !== (r1 - r0 + 1) * (c1 - c0 + 1)) return false;
  }
  return true;
}
function viewIssue(id) {
  const i = C.issues.find(x => x.id === id && (x.status === 'published' || ADMIN));
  if (!i) return `<div class="wrap"><p class="empty">Басылым табылмады.</p></div>`;
  return `<div class="wrap"><div class="row" style="margin-bottom:14px"><a class="btn ghost sm" href="#${esc(sec('library')?.id || 'library')}">← Басылымдар қоры</a>${ADMIN ? `<a class="btn sm" href="#build-${esc(i.id)}">Өңдеу</a>` : ''}</div>${i.layout ? `<div class="paper">${layoutHTML(i, false)}<div class="pfoot">Басылым «${esc(C.site.title)}» платформасының визуалды редакторында жасалды.</div></div>` : paperHTML(i)}</div>`;
}

/* ---------- 6. library ---------- */
function viewLibrary(s) {
  const iss = pubIssues();
  return `<div class="wrap">${sectionHead(s)}
  ${ADMIN ? '<div class="tools"><button class="btn" data-a="newIssue">+ Жаңа газет</button></div>' : ''}
  ${iss.length ? `<div class="issues">${iss.map(i => { const ph = (i.photos || []).map(phById).filter(Boolean).slice(0, 2); return `<div><a class="issue" href="#issue-${esc(i.id)}"><div class="front">
    <div class="fm" style="font-size:34px">${esc(i.name)}</div><div class="fl"><span>№${esc(i.no)}</span><span>${esc(i.period)}</span></div>
    <h3 style="font-size:26px">${esc(i.headline)}</h3>
    ${ph.length ? `<div class="fi">${ph.map(p => `<img src="${esc(safeSrc(p.src))}" alt="">`).join('')}</div>` : ''}
    <div class="lines"></div><p class="small muted" style="margin-top:8px">${esc(i.author)}${i.school ? ' · ' + esc(i.school) : ''} · ${esc(i.published)}</p></div></a>
    ${ADMIN ? `<div class="adm"><a class="btn ghost sm" href="#build-${esc(i.id)}">Өңдеу</a><button class="btn ghost sm" data-a="unpubIssue" data-id="${esc(i.id)}">Жобаға қайтару</button><button class="btn danger sm" data-a="delIssue" data-id="${esc(i.id)}">Жою</button></div>` : ''}</div>`; }).join('')}</div>` : '<p class="empty">Әзірге жарияланған газет жоқ.</p>'}</div>`;
}

/* ---------- custom sections ---------- */
function viewCustom(s) {
  s.cards = s.cards || [];
  return `<div class="wrap">${sectionHead(s)}
  ${ADMIN ? `<div class="tools"><button class="btn" data-a="addCard" data-id="${esc(s.id)}">+ Карточка қосу</button></div>` : ''}
  ${s.cards.length ? `<div class="grid">${s.cards.map((c, n) => `<article class="sheet">${safeSrc(c.img) ? `<img src="${esc(safeSrc(c.img))}" alt="${esc(c.title)}" style="margin-bottom:10px;filter:sepia(.3)">` : ''}<h3>${esc(c.title)}</h3>${paras(c.text)}
    ${ADMIN ? `<div class="adm"><button class="btn ghost sm" data-a="editCard" data-id="${esc(s.id)}" data-n="${n}">Өңдеу</button><button class="btn danger sm" data-a="delCard" data-id="${esc(s.id)}" data-n="${n}">Жою</button></div>` : ''}</article>`).join('')}</div>` : '<p class="empty">Бұл бөлімде әзірге мазмұн жоқ.</p>'}</div>`;
}


/* ---------- articles (авторлық мақалалар) ---------- */
const DESIGNS = [
  { id: 'classic', name: 'Классикалық газет', desc: 'Тақырып, лид, екі бағанды мәтін, сурет жоғарыда.' },
  { id: 'magazine', name: 'Журнал мұқабасы', desc: 'Үлкен сурет үстінде тақырып, кең бір бағанды мәтін.' },
  { id: 'columns', name: 'Үш бағанды бет', desc: 'Ескі газет беті: бас әріп, үш баған, сызықтар.' },
  { id: 'letter', name: 'Хат / естелік', desc: 'Қағаз парақ, курсив, соңында автордың қолы.' }
];
const OKTAG = { P: 1, H2: 1, H3: 1, B: 1, STRONG: 1, I: 1, EM: 1, U: 1, BLOCKQUOTE: 1, UL: 1, OL: 1, LI: 1, BR: 1, IMG: 1, A: 1, FIGURE: 1, FIGCAPTION: 1, DIV: 1, SPAN: 1, HR: 1 };
function clean(html) {
  const d = new DOMParser().parseFromString('<div>' + String(html || '') + '</div>', 'text/html');
  const root = d.body.firstChild;
  const walk = n => { Array.from(n.childNodes).forEach(c => {
    if (c.nodeType === 3) return;
    if (c.nodeType !== 1) { c.remove(); return; }
    if (!OKTAG[c.tagName]) {
      if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|SVG|MATH|TEMPLATE|FORM|INPUT|BUTTON|TEXTAREA|SELECT)$/.test(c.tagName)) { c.remove(); return; }
      walk(c); while (c.firstChild) c.parentNode.insertBefore(c.firstChild, c); c.remove(); return;
    }
    Array.from(c.attributes).forEach(a => {
      const k = a.name.toLowerCase();
      if (c.tagName === 'IMG' && (k === 'src' && safeSrc(a.value) || k === 'alt')) return;
      if (c.tagName === 'A' && k === 'href' && /^https?:\/\//i.test(a.value)) return;
      c.removeAttribute(a.name);
    });
    if (c.tagName === 'IMG' && !c.getAttribute('src')) { c.remove(); return; }
    if (c.tagName === 'A') { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener'); }
    walk(c);
  }); };
  walk(root);
  return root.innerHTML;
}
const htmlText = h => { const d = new DOMParser().parseFromString('<div>' + clean(h) + '</div>', 'text/html'); return Array.from(d.body.firstChild.querySelectorAll('p,h2,h3,blockquote,li')).map(e => e.textContent.trim()).filter(Boolean).join('\n\n') || d.body.textContent.trim(); };
const postById = id => C.articles.find(a => a.id === id);
const pubPosts = () => C.articles.filter(a => a.status === 'published').sort((a, b) => String(b.date).localeCompare(String(a.date)));
function postHTML(a) {
  const cover = safeSrc(a.cover), meta = `${esc(a.author || '—')}${a.date ? ' · ' + esc(a.date) : ''}`, body = clean(a.body) || '<p class="muted">Мақала мәтіні осында болады.</p>';
  const rub = a.rubric ? `<div class="pb-h">${esc(a.rubric)}</div>` : '';
  if (a.design === 'magazine') return `<article class="post d-mag">${cover ? `<div class="mcov"><img src="${esc(cover)}" alt=""><div class="mcap">${rub}<h1>${esc(a.title || 'Мақала тақырыбы')}</h1>${a.lead ? `<p>${esc(a.lead)}</p>` : ''}</div></div>` : `${rub}<h1>${esc(a.title || 'Мақала тақырыбы')}</h1>${a.lead ? `<p class="ld">${esc(a.lead)}</p>` : ''}`}<div class="meta">${meta}</div><div class="pbody">${body}</div></article>`;
  if (a.design === 'columns') return `<article class="post d-cols"><div class="pt"><span>${esc(C.site.title)}</span><span>${esc(a.rubric || '')}</span><span>${esc(a.date || '')}</span></div><h1>${esc(a.title || 'Мақала тақырыбы')}</h1>${a.lead ? `<p class="ld">${esc(a.lead)}</p>` : ''}${cover ? `<img class="cv" src="${esc(cover)}" alt="">` : ''}<div class="pbody">${body}</div><p class="by">Авторы: ${esc(a.author || '—')}</p></article>`;
  if (a.design === 'letter') return `<article class="post d-letter">${rub}<h1>${esc(a.title || 'Мақала тақырыбы')}</h1>${cover ? `<img class="cv" src="${esc(cover)}" alt="">` : ''}${a.lead ? `<p class="ld">${esc(a.lead)}</p>` : ''}<div class="pbody">${body}</div><p class="sign">${esc(a.author || '')}<br><span>${esc(a.date || '')}</span></p></article>`;
  return `<article class="post d-classic">${rub}<h1>${esc(a.title || 'Мақала тақырыбы')}</h1><div class="meta">${meta}</div>${cover ? `<img class="cv" src="${esc(cover)}" alt="">` : ''}${a.lead ? `<p class="ld">${esc(a.lead)}</p>` : ''}<div class="pbody">${body}</div></article>`;
}
function designMini(d) {
  const L = '<i class="l"></i><i class="l"></i><i class="l s"></i>';
  const m = { classic: `<b class="t"></b><i class="im"></i>${L}`, magazine: `<i class="im big"><b class="t w"></b></i>${L}`, columns: `<b class="t c"></b><span class="c3"><i></i><i></i><i></i></span>`, letter: `<span class="let"><b class="t c"></b>${L}<i class="sg"></i></span>` };
  return `<div class="dmini dm-${d.id}">${m[d.id]}</div>`;
}
function viewPost(id) {
  const a = postById(id);
  if (!a || (a.status !== 'published' && !ADMIN)) return `<div class="wrap"><p class="empty">Мақала табылмады.</p></div>`;
  return `<div class="wrap"><div class="row" style="margin-bottom:14px"><a class="btn ghost sm" href="#${esc(sec('studio')?.id || 'studio')}">← Мақалалар</a>${ADMIN ? `<a class="btn sm" href="#post-edit-${esc(a.id)}">Өңдеу</a>` : ''}${a.status !== 'published' ? '<span class="pill">Жоба (көрушілерге көрінбейді)</span>' : ''}</div>${postHTML(a)}</div>`;
}
let postId = null, rteTimer = null;
function viewPostEdit(id) {
  const a = postById(id); if (!a) return `<div class="wrap"><p class="empty">Мақала табылмады.</p></div>`;
  postId = id;
  const tb = [['bold', '<b>Қ</b>', 'Қалың'], ['italic', '<i>К</i>', 'Курсив'], ['underline', '<u>А</u>', 'Асты сызылған'], ['h2', 'Т1', 'Үлкен тақырып'], ['h3', 'Т2', 'Кіші тақырып'], ['p', '¶', 'Қарапайым абзац'], ['blockquote', '❝', 'Дәйексөз'], ['insertUnorderedList', '• Тізім', 'Белгіленген тізім'], ['insertOrderedList', '1. Тізім', 'Нөмірленген тізім'], ['link', 'Сілтеме', 'Сілтеме қою'], ['image', 'Сурет', 'Сурет қою'], ['insertHorizontalRule', '―', 'Бөлгіш сызық'], ['removeFormat', 'Тазалау', 'Пішімді алып тастау'], ['undo', '↶', 'Болдырмау'], ['redo', '↷', 'Қайтару']];
  return `<div class="wrap">
  <div class="row" style="justify-content:space-between;margin-bottom:12px"><div><div class="pb-h">Редакторлық шеберхана · мақала редакторы</div><h1>${a.title ? esc(a.title) : 'Жаңа мақала'}</h1></div>
  <div class="row"><span class="pill" id="pstat">${a.status === 'published' ? 'Жарияланған' : 'Жоба'}</span>
  <button class="btn" data-a="postPublish">${a.status === 'published' ? 'Сақтау' : 'Жариялау'}</button>
  ${a.status === 'published' ? '<button class="btn ghost" data-a="postDraft">Жобаға қайтару</button>' : ''}
  <a class="btn ghost" href="#post-${esc(a.id)}">Қарау</a><button class="btn danger" data-a="delPost" data-id="${esc(a.id)}">Жою</button></div></div>
  <div class="studio"><div>
    <fieldset class="fs"><legend>1. Дизайн нұсқасы</legend><div class="tpls">${DESIGNS.map(d => `<button class="tpl ${d.id === a.design ? 'on' : ''}" data-design="${d.id}">${designMini(d)}<b>${esc(d.name)}</b><small>${esc(d.desc)}</small></button>`).join('')}</div></fieldset>
    <fieldset class="fs"><legend>2. Негізгі мәліметтер</legend>
      <label>Тақырыбы<input type="text" data-p="title" value="${esc(a.title)}"></label>
      <label>Лид (қысқаша кіріспе)<textarea data-p="lead" rows="3">${esc(a.lead)}</textarea></label>
      <div class="two"><label>Авторы<input type="text" data-p="author" value="${esc(a.author)}"></label><label>Күні<input type="date" data-p="date" value="${esc(a.date)}"></label></div>
      <label>Айдар (рубрика)<input type="text" data-p="rubric" value="${esc(a.rubric)}" list="rubrics" placeholder="мысалы: Тарихи зерттеу"><datalist id="rubrics"><option>Тарихи зерттеу</option><option>Сұхбат</option><option>Дерек сөйлейді</option><option>Тұлға</option><option>Естелік</option></datalist></label>
      <label>Мұқаба суреті<input type="file" accept="image/*" id="pcover"></label>
      <div class="row">${safeSrc(a.cover) ? `<img src="${esc(safeSrc(a.cover))}" alt="" style="max-height:90px;width:auto"><button class="btn danger sm" data-a="postNoCover">Суретті алып тастау</button>` : '<span class="small muted">Сурет таңдалмаған</span>'}</div>
      <p class="small muted">немесе фотохроникадан таңдаңыз:</p>
      <div class="picks">${C.photos.map(p => `<label><input type="radio" name="pcv" data-pcv="${esc(p.id)}" ${p.src === a.cover ? 'checked' : ''}><img src="${esc(safeSrc(p.src))}" alt="">${esc(p.title)}</label>`).join('')}</div>
    </fieldset>
    <fieldset class="fs"><legend>3. Мәтін</legend>
      <div class="tb" role="toolbar" aria-label="Пішімдеу">${tb.map(([c, l, t]) => `<button type="button" data-cmd="${c}" title="${t}" aria-label="${t}">${l}</button>`).join('')}</div>
      <input type="file" accept="image/*" id="rteimg" hidden>
      <div class="rte" id="rte" contenteditable="true" spellcheck="true">${clean(a.body) || '<p><br></p>'}</div>
      <p class="small muted">Мәтінді Word немесе сайттан көшіріп қоюға болады: артық пішім өздігінен тазаланады. Өзгерістер автоматты түрде сақталады.</p>
    </fieldset>
  </div>
  <div class="pv"><div class="pb-h">Алдын ала қарау</div><div id="pv2"></div></div></div></div>`;
}
function renderPostPreview() { const a = postById(postId); if (a && $('#pv2')) $('#pv2').innerHTML = postHTML(a); }
function rteSync() { const a = postById(postId), r = $('#rte'); if (!a || !r) return; a.body = clean(r.innerHTML); touch(); renderPostPreview(); }
function rteCmd(c) {
  const r = $('#rte'); r.focus();
  if (c === 'h2' || c === 'h3' || c === 'p' || c === 'blockquote') document.execCommand('formatBlock', false, c.toUpperCase());
  else if (c === 'link') { const u = window.prompt('Сілтеме мекенжайы (https://…)', 'https://'); if (u && /^https?:\/\//i.test(u)) document.execCommand('createLink', false, u); }
  else if (c === 'image') { $('#rteimg').click(); return; }
  else document.execCommand(c, false, null);
  rteSync();
}

/* ---------- admin panel ---------- */
let admTab = 'articles';
function viewAdmin() {
  const tabs = [['articles', 'Мақалалар', C.articles.length], ['events', 'Хронология (даталар)', C.events.length], ['docs', 'Деректер', C.docs.length], ['photos', 'Суреттер', C.photos.length], ['issues', 'Газеттер', C.issues.length], ['sections', 'Бөлімдер', C.sections.length]];
  const st = s => s === 'published' ? '<span class="pill">Жарияланған</span>' : '<span class="pill ill">Жоба</span>';
  const btns = (e, d) => `<td class="acts">${e}${d}</td>`;
  const T = {
    articles: [`<button class="btn" data-a="newPost">+ Жаңа мақала</button>`, ['Тақырыбы', 'Авторы', 'Күні', 'Дизайн', 'Күйі', ''], C.articles.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).map(a => `<tr><td><a href="#post-${esc(a.id)}">${esc(a.title || 'Атаусыз')}</a></td><td>${esc(a.author)}</td><td>${esc(a.date)}</td><td>${esc(DESIGNS.find(d => d.id === a.design)?.name)}</td><td>${st(a.status)}</td>${btns(`<a class="btn ghost sm" href="#post-edit-${esc(a.id)}">Өңдеу</a>`, `<button class="btn danger sm" data-a="delPost" data-id="${esc(a.id)}">Жою</button>`)}</tr>`)],
    events: [`<button class="btn" data-a="addEvent">+ Жаңа дата / оқиға</button>`, ['Жылы', 'Уақыты', 'Оқиға', 'Орны', ''], evSorted().map(e => `<tr><td><b>${esc(e.year)}</b></td><td>${esc(e.date)}</td><td>${esc(e.title)}</td><td>${esc(C.places[e.place]?.name || '—')}</td>${btns(`<button class="btn ghost sm" data-a="editEvent" data-id="${esc(e.id)}">Өңдеу</button>`, `<button class="btn danger sm" data-a="delEvent" data-id="${esc(e.id)}">Жою</button>`)}</tr>`)],
    docs: [`<button class="btn" data-a="addDoc">+ Жаңа дерек</button>`, ['Жылы', 'Атауы', 'Түрі', 'Авторы', ''], C.docs.slice().sort((a, b) => (a.year || 0) - (b.year || 0)).map(d => `<tr><td><b>${esc(d.year)}</b></td><td>${esc(d.title)}</td><td>${esc(d.kind)}</td><td>${esc(d.author)}</td>${btns(`<button class="btn ghost sm" data-a="editDoc" data-id="${esc(d.id)}">Өңдеу</button>`, `<button class="btn danger sm" data-a="delDoc" data-id="${esc(d.id)}">Жою</button>`)}</tr>`)],
    photos: [`<button class="btn" data-a="addPhoto">+ Жаңа сурет</button>`, ['Сурет', 'Атауы', 'Уақыты', ''], C.photos.map(p => `<tr><td><img src="${esc(safeSrc(p.src))}" alt="" style="width:70px;height:52px;object-fit:cover"></td><td>${esc(p.title)}${p.ill ? ' <span class="pill ill">иллюстрация</span>' : ''}</td><td>${esc(p.period)}</td>${btns(`<button class="btn ghost sm" data-a="editPhoto" data-id="${esc(p.id)}">Өңдеу</button>`, `<button class="btn danger sm" data-a="delPhoto" data-id="${esc(p.id)}">Жою</button>`)}</tr>`)],
    issues: [`<button class="btn" data-a="newIssue">+ Жаңа газет</button>`, ['Газет', 'Тақырыбы', 'Шаблон', 'Күйі', ''], C.issues.map(i => `<tr><td>${esc(i.name)} №${esc(i.no)}</td><td>${esc(i.headline || 'Атаусыз')}</td><td>${esc(TPL.find(t => t.id === i.tpl)?.name)}</td><td>${st(i.status)}</td>${btns(`<a class="btn ghost sm" href="#build-${esc(i.id)}">Өңдеу</a>`, `<button class="btn danger sm" data-a="delIssue" data-id="${esc(i.id)}">Жою</button>`)}</tr>`)],
    sections: [`<button class="btn" data-a="addSection">+ Жаңа бөлім</button>`, ['№', 'Атауы', 'Түрі', 'Көрінуі', ''], C.sections.map((s, n) => `<tr><td>${n + 1}</td><td><a href="#${esc(s.id)}">${esc(s.title)}</a></td><td>${s.type === 'custom' ? 'Қосымша бөлім' : 'Негізгі бөлім'}</td><td>${s.hidden ? 'Жасырын' : 'Көрінеді'}</td>${btns(`<button class="btn ghost sm" data-a="editSection" data-id="${esc(s.id)}">Өңдеу</button>`, s.type === 'custom' ? `<button class="btn danger sm" data-a="delSection" data-id="${esc(s.id)}">Жою</button>` : '')}</tr>`)]
  };
  const [add, head, rows] = T[admTab];
  return `<div class="wrap"><div class="pb-h">Әкімші</div><h1>Басқару панелі</h1>
  <p>Сайттың барлық мазмұнын осы жерден қосып, өзгертіп, өшіре аласыз. Өзгерістер алдымен осы браузерде сақталады, содан кейін жоғарыдағы «Сайтқа жариялау» батырмасы оларды барлық көрушіге шығарады.</p>
  <div class="dtabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" class="${k === admTab ? 'on' : ''}" data-adm="${k}">${l} (${n})</button>`).join('')}</div>
  <div class="tools">${add}</div>
  <div class="sheet scroll"><table class="cmpt"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${head.length}">Әзірге бос.</td></tr>`}</tbody></table></div></div>`;
}

/* ---------- after render ---------- */
function after(h) {
  if ($('#docs')) renderDocs();
  if ($('#wheel')) renderTimeline();
  if ($('#book')) renderBook();
  if ($('#pv')) renderPreview();
  if ($('#pv2')) renderPostPreview();
  if ($('#canvas')) setTimeout(markOverflow, 300);
}

/* ---------- generic form ---------- */
function formModal(title, fields, val, onSave) {
  openModal(`<h2>${esc(title)}</h2><form class="form" id="ff">${fields.map(f => {
    const v = val[f.k] ?? '';
    const hint = f.hint ? `<span class="hint">${esc(f.hint)}</span>` : '';
    if (f.t === 'ta') return `<label>${esc(f.l)}${hint}<textarea name="${f.k}" rows="${f.rows || 4}">${esc(v)}</textarea></label>`;
    if (f.t === 'sel') return `<label>${esc(f.l)}${hint}<select name="${f.k}">${f.o.map(([a, b]) => `<option value="${esc(a)}" ${String(a) === String(v) ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>`;
    if (f.t === 'chk') return `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="${f.k}" ${v ? 'checked' : ''}> ${esc(f.l)}</label>`;
    if (f.t === 'img') return `<label>${esc(f.l)}${hint}<input type="file" accept="image/*" data-img="${f.k}"><input type="hidden" name="${f.k}" value="${esc(v)}"><img data-imgpv="${f.k}" src="${esc(safeSrc(v))}" alt="" style="max-height:160px;width:auto;${safeSrc(v) ? '' : 'display:none'}"></label>`;
    return `<label>${esc(f.l)}${hint}<input type="${f.t === 'num' ? 'number' : 'text'}" name="${f.k}" value="${esc(v)}" ${f.req ? 'required' : ''}></label>`;
  }).join('')}<p class="err" id="ferr"></p><div class="row"><button class="btn" type="submit">Сақтау</button><button class="btn ghost" type="button" data-close>Болдырмау</button></div></form>`);
  $$('#ff [data-img]').forEach(inp => inp.addEventListener('change', async () => {
    const file = inp.files[0]; if (!file) return;
    try { const url = await compress(file); $(`#ff input[name="${inp.dataset.img}"]`).value = url; const pv = $(`#ff [data-imgpv="${inp.dataset.img}"]`); pv.src = url; pv.style.display = ''; }
    catch { $('#ferr').textContent = 'Суретті оқу мүмкін болмады.'; }
  }));
  $('#ff').addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target), out = {};
    fields.forEach(f => { out[f.k] = f.t === 'chk' ? fd.has(f.k) : (f.t === 'num' ? Number(fd.get(f.k)) || 0 : String(fd.get(f.k) ?? '').trim()); });
    const miss = fields.find(f => f.req && !out[f.k]);
    if (miss) { $('#ferr').textContent = `«${miss.l}» өрісін толтырыңыз.`; return; }
    onSave(out); closeModal(); changed(); route();
  });
}
function compress(file, max = 1200) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onerror = rej;
    r.onload = () => { const im = new Image(); im.onerror = rej; im.onload = () => {
      const s = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', .8)); }; im.src = r.result; };
    r.readAsDataURL(file);
  });
}
const confirmBox = (msg, ok) => {
  openModal(`<h2>Растау</h2><p>${esc(msg)}</p><div class="row"><button class="btn danger" id="yes">Иә, жою</button><button class="btn ghost" data-close>Болдырмау</button></div>`, true);
  $('#yes').onclick = () => { ok(); closeModal(); changed(); route(); };
};

const DOC_F = [
  { k: 'title', l: 'Атауы', req: true }, { k: 'year', l: 'Жылы (сан)', t: 'num', req: true }, { k: 'date', l: 'Нақты уақыты', hint: 'мысалы: 1913 ж., 2 ақпан' },
  { k: 'kind', l: 'Түрі', hint: 'Газет, Хат, Петиция, Кітап…' }, { k: 'author', l: 'Авторы' }, { k: 'origin', l: 'Шыққан / сақталған жері' },
  { k: 'type', l: 'Мәтін түрі', t: 'sel', o: [['quote', 'Түпнұсқадан үзінді'], ['summary', 'Мазмұны (қысқаша баяндау)']] },
  { k: 'text', l: 'Мәтін', t: 'ta', rows: 6, req: true }, { k: 'outside', l: 'Қысқаша тарихи түсіндірме', t: 'ta' },
  { k: 'stance', l: 'Үлгі талдау: авторлық ұстаным', t: 'ta', rows: 3 }, { k: 'idea', l: 'Үлгі талдау: негізгі идея', t: 'ta', rows: 3 }, { k: 'sig', l: 'Үлгі талдау: тарихи маңызы', t: 'ta', rows: 3 },
  { k: 'gloss', l: 'Сөздік', t: 'ta', hint: 'әр жолға: сөз — мағынасы', rows: 3 }, { k: 'qs', l: 'Зерттеу сұрақтары', t: 'ta', hint: 'әр жолға бір сұрақ', rows: 3 },
  { k: 'img', l: 'Құжаттың суреті (міндетті емес)', t: 'img' }
];
const PH_F = [
  { k: 'img', l: 'Сурет', t: 'img', req: true }, { k: 'title', l: 'Атауы', req: true }, { k: 'period', l: 'Уақыты' }, { k: 'place', l: 'Орны' },
  { k: 'what', l: 'Не бейнеленген', t: 'ta', rows: 3 }, { k: 'source', l: 'Дереккөз (мұрағат, қор, сілтеме)' }, { k: 'question', l: 'Талдау сұрағы', t: 'ta', rows: 2 },
  { k: 'ill', l: 'Бұл — көркем иллюстрация (тарихи фото емес)', t: 'chk' }
];

/* ---------- actions ---------- */
const A = {
  addSection() {
    formModal('Жаңа бөлім', [{ k: 'title', l: 'Атауы', req: true }, { k: 'ribbon', l: 'Таспадағы жазу' }, { k: 'intro', l: 'Сипаттамасы', t: 'ta' }, { k: 'action', l: 'Зерттеу әрекеті' }], {}, v => {
      const id = 'b' + uid(); C.sections.push({ id, type: 'custom', hidden: false, cards: [], ...v }); setTimeout(() => location.hash = id);
    });
  },
  editSection(id) {
    const s = C.sections.find(x => x.id === id); if (!s) return;
    const i = C.sections.indexOf(s);
    formModal('Бөлімді өңдеу', [{ k: 'title', l: 'Атауы', req: true }, { k: 'ribbon', l: 'Таспадағы жазу' }, { k: 'intro', l: 'Сипаттамасы', t: 'ta' }, { k: 'action', l: 'Зерттеу әрекеті' },
      { k: 'pos', l: 'Реттік орны', t: 'sel', o: C.sections.map((x, n) => [n, `${n + 1}`]) }, { k: 'hidden', l: 'Бөлімді көрушілерден жасыру', t: 'chk' }], { ...s, pos: i }, v => {
      const pos = Number(v.pos); delete v.pos; Object.assign(s, v);
      C.sections.splice(i, 1); C.sections.splice(pos, 0, s);
    });
  },
  delSection(id) { confirmBox('Бөлім және оның мазмұны жойылады.', () => { C.sections = C.sections.filter(s => s.id !== id); location.hash = ''; }); },
  addCard(id) { const s = C.sections.find(x => x.id === id); formModal('Жаңа карточка', [{ k: 'title', l: 'Тақырыбы', req: true }, { k: 'text', l: 'Мәтіні', t: 'ta', rows: 6 }, { k: 'img', l: 'Сурет', t: 'img' }], {}, v => (s.cards = s.cards || []).push(v)); },
  editCard(id, n) { const s = C.sections.find(x => x.id === id); formModal('Карточканы өңдеу', [{ k: 'title', l: 'Тақырыбы', req: true }, { k: 'text', l: 'Мәтіні', t: 'ta', rows: 6 }, { k: 'img', l: 'Сурет', t: 'img' }], s.cards[n], v => Object.assign(s.cards[n], v)); },
  delCard(id, n) { const s = C.sections.find(x => x.id === id); confirmBox('Карточка жойылады.', () => s.cards.splice(n, 1)); },
  addDoc() { formModal('Жаңа дерек', DOC_F, { type: 'quote', year: 1913 }, v => C.docs.push(docFrom(v, { id: 'd' + uid() }))); },
  editDoc(id) { const d = docById(id); formModal('Деректі өңдеу', DOC_F, { ...d, gloss: (d.glossary || []).map(g => g.join(' — ')).join('\n'), qs: (d.questions || []).join('\n') }, v => docFrom(v, d)); },
  delDoc(id) { confirmBox('Дерек архивтен жойылады.', () => { C.docs = C.docs.filter(d => d.id !== id); arch.cmp = arch.cmp.filter(x => x !== id); }); },
  addEvent() { formModal('Жаңа оқиға', evF(), {}, v => C.events.push(evFrom(v, { id: 'e' + uid() }))); },
  editEvent(id) { const e = evById(id); formModal('Оқиғаны өңдеу', evF(), { ...e, place: e.place }, v => evFrom(v, e)); },
  delEvent(id) { confirmBox('Оқиға хронологиядан жойылады.', () => { C.events = C.events.filter(e => e.id !== id); tlActive = null; }); },
  addPhoto() { formModal('Жаңа сурет', PH_F, {}, v => C.photos.push(phFrom(v, { id: 'p' + uid() }))); },
  editPhoto(id) { const p = phById(id); formModal('Суретті өңдеу', PH_F, { ...p, img: p.src }, v => phFrom(v, p)); },
  delPhoto(id) { confirmBox('Сурет фотохроникадан жойылады.', () => { C.photos = C.photos.filter(p => p.id !== id); }); },
  newIssue() { const s = sec('studio'); if (s && location.hash.slice(1) !== s.id) location.hash = s.id; else route(); setTimeout(() => $('.tpls')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); },
  delIssue(id) { confirmBox('Газет толығымен жойылады.', () => { C.issues = C.issues.filter(i => i.id !== id); if (location.hash.includes(id)) location.hash = sec('library')?.id || ''; }); },
  unpubIssue(id) { const i = C.issues.find(x => x.id === id); i.status = 'draft'; changed(); route(); toast('Газет жобаларға қайтарылды.'); },
  pubIssue() {
    const i = C.issues.find(x => x.id === edId); if (!i) return;
    if (!i.headline || !i.body) { toast('Газетті жариялау үшін бас мақаланың тақырыбы мен мәтінін толтырыңыз.'); return; }
    if (i.status !== 'published') { i.status = 'published'; i.published = today(); }
    changed(); location.hash = 'issue-' + i.id;
    toast('Газет басылымдар қорына қосылды. Сайтқа шығару үшін «Сайтқа жариялау» батырмасын басыңыз.', 5000);
  },
  fillAnalysis() {
    const i = C.issues.find(x => x.id === edId), d = docById(i.doc); if (!d) { toast('Алдымен деректі таңдаңыз.'); return; }
    i.analysis = { stance: d.stance || '', idea: d.idea || '', sig: d.sig || '', evidence: d.type === 'quote' ? d.text.split('\n')[0] : '' }; changed(); route();
  },
  fillSources() {
    const i = C.issues.find(x => x.id === edId);
    const ds = new Set([i.doc, ...i.events.map(e => evById(e)?.doc)].filter(Boolean));
    i.editor.sources = [...ds].map(docById).filter(Boolean).map(d => `${d.title} (${d.date}). ${d.origin}.`).join('\n'); changed(); route();
  },
  publish() { publishToGitHub(); },
  saveNow() { saveNow(); },
  newPost() { const a = { id: 'a' + uid(), status: 'draft', design: 'classic', title: '', lead: '', author: '', date: today(), rubric: 'Тарихи зерттеу', cover: '', body: '' }; C.articles.push(a); changed(); location.hash = 'post-edit-' + a.id; },
  delPost(id) { confirmBox('Мақала толығымен жойылады.', () => { C.articles = C.articles.filter(a => a.id !== id); if (location.hash.includes(id)) location.hash = sec('studio')?.id || ''; }); },
  postPublish() { const a = postById(postId); if (!a) return; rteSync(); if (!a.title) { toast('Мақаланың тақырыбын жазыңыз.'); return; } a.status = 'published'; changed(); location.hash = 'post-' + a.id; toast('Мақала жарияланды. Барлығына көрінуі үшін «Сайтқа жариялау» батырмасын басыңыз.', 5000); },
  postDraft() { const a = postById(postId); a.status = 'draft'; changed(); route(); },
  postNoCover() { const a = postById(postId); a.cover = ''; changed(); route(); },
  export() {
    const s = JSON.stringify(C, null, 2);
    openModal(`<h2>Мазмұн көшірмесі (JSON)</h2><p class="small">Бұл мәтінді <code>data/content.json</code> файлына қойып, GitHub-қа қолмен жүктеуге болады.</p><textarea id="jx" rows="14" style="font:13px monospace">${esc(s)}</textarea><div class="row" style="margin-top:10px"><button class="btn" id="jc">Көшіру</button><button class="btn ghost" id="jd">Файл ретінде жүктеп алу</button></div>`);
    $('#jc').onclick = () => navigator.clipboard.writeText(s).then(() => toast('Көшірілді'), () => { $('#jx').select(); toast('Мәтінді белгілеп, Ctrl+C басыңыз'); });
    $('#jd').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([s], { type: 'application/json' })); a.download = 'content.json'; a.click(); };
  },
  discard() { openModal(`<h2>Өзгерістерді болдырмау</h2><p>Жарияланбаған барлық өзгеріс жойылып, сайттағы нұсқа қайта жүктеледі.</p><div class="row"><button class="btn danger" id="yes">Болдырмау</button><button class="btn ghost" data-close>Жоқ</button></div>`, true);
    $('#yes').onclick = () => { ls.del(K.work); C = clone(PUB); normalize(); dirty = false; closeModal(); renderChrome(); route(); }; }
};
function docFrom(v, d) {
  Object.assign(d, { title: v.title, year: v.year, date: v.date || String(v.year), kind: v.kind, author: v.author, origin: v.origin, type: v.type, text: v.text, outside: v.outside, stance: v.stance, idea: v.idea, sig: v.sig, img: v.img,
    glossary: lines(v.gloss).map(l => { const m = l.split(/\s+[—–-]\s+/); return [m[0], m.slice(1).join(' — ')]; }), questions: lines(v.qs) });
  return d;
}
function evF() {
  return [{ k: 'year', l: 'Жылы', req: true }, { k: 'date', l: 'Нақты уақыты' }, { k: 'title', l: 'Оқиға атауы', req: true },
    { k: 'place', l: 'Орны (картада)', t: 'sel', o: [['', '— картада жоқ —'], ...Object.entries(C.places).map(([k, p]) => [k, p.name]), ['__new', '+ Жаңа орын…']] },
    { k: 'newPlace', l: 'Жаңа орын: атауы', hint: 'тек «Жаңа орын» таңдалса' }, { k: 'lon', l: 'Жаңа орын: бойлығы (мысалы 71.4)' }, { k: 'lat', l: 'Жаңа орын: ендігі (мысалы 51.1)' },
    { k: 'text', l: 'Сипаттамасы', t: 'ta' }, { k: 'cause', l: 'Себебі', t: 'ta', rows: 2 }, { k: 'effect', l: 'Салдары', t: 'ta', rows: 2 },
    { k: 'doc', l: 'Байланысты дерек', t: 'sel', o: [['', '—'], ...C.docs.map(d => [d.id, `${d.year} · ${d.title}`])] }];
}
function evFrom(v, e) {
  let place = v.place;
  if (place === '__new') { if (v.newPlace && !isNaN(parseFloat(v.lon)) && !isNaN(parseFloat(v.lat))) { place = 'pl' + uid(); C.places[place] = { name: v.newPlace, lon: parseFloat(v.lon), lat: parseFloat(v.lat) }; } else place = ''; }
  Object.assign(e, { year: v.year, date: v.date || v.year, title: v.title, place, text: v.text, cause: v.cause, effect: v.effect, doc: v.doc });
  tlActive = e.id; return e;
}
function phFrom(v, p) { Object.assign(p, { src: v.img, title: v.title, period: v.period, place: v.place, what: v.what, source: v.source, question: v.question, ill: v.ill }); return p; }


/* ---------- визуалды бет редакторы (page builder) ---------- */
const ROW = 20, GAP = 8, COLS = 12;
const BTYPES = { mast: 'Газет бас тақтасы', head: 'Тақырып', text: 'Мәтін', image: 'Сурет', quote: 'Дәйексөз', doc: 'Архив деректі', tl: 'Хронология', post: 'Мақала', line: 'Өрнек сызық' };
const BORDERS = [['none', 'Жоқ'], ['thin', 'Жіңішке'], ['double', 'Қос сызық'], ['frame', 'Рамка'], ['torn', 'Жыртық қағаз'], ['shadow', 'Көлеңкелі']];
const BGS = [['none', 'Мөлдір'], ['paper', 'Ескі қағаз'], ['light', 'Ашық'], ['dark', 'Қою'], ['bur', 'Бордо']];
let bId = null, bSel = null, hist = [], fut = [], bDrag = null;
const curIssue = () => C.issues.find(x => x.id === bId);
const blkById = id => (curIssue()?.layout?.blocks || []).find(b => b.id === id);
const nb = (type, x, y, w, h, o) => Object.assign({ id: 'k' + uid(), type, x, y, w, h, z: 1, border: 'none', bg: 'none', align: 'left' }, o || {});
const parasHTML = t => String(t || '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
function edNoteHTML(ed) {
  ed = ed || {};
  return [['Зерттеу сұрағы', ed.question], ['Негізгі дәлелдер', ed.args], ['Деректер тізімі', ed.sources], ['Авторлық қорытынды', ed.conclusion]].filter(x => x[1]).map(([h, v]) => `<h3>${h}</h3>${parasHTML(v)}`).join('') || '<h3>Редактордың жазбасы</h3><p>Зерттеу сұрағы, негізгі дәлелдер, деректер тізімі және авторлық қорытынды.</p>';
}
function layoutFromTemplate(i, tpl) {
  const ph = (i.photos || []).map(phById).filter(Boolean);
  const img = (n, x, y, w, h) => nb('image', x, y, w, h, { src: ph[n] ? ph[n].src : '', cap: ph[n] ? ph[n].title + (ph[n].period ? ', ' + ph[n].period : '') : '', fit: 'cover', border: 'frame' });
  const head = (x, y, w, h) => nb('head', x, y, w, h, { text: i.headline || 'Газет тақырыбы', size: 40 });
  const text = (x, y, w, h) => nb('text', x, y, w, h, { html: (i.lead ? `<p><b>${esc(i.lead)}</b></p>` : '') + (parasHTML(i.body) || '<p>Мақала мәтінін осында жазыңыз. Блокты екі рет басып, мәтінді тікелей өңдеңіз.</p>'), cols: w >= 7 ? 2 : 1 });
  const doc = (x, y, w, h) => nb('doc', x, y, w, h, { docId: i.doc || (C.docs[0] && C.docs[0].id), border: 'double', bg: 'paper' });
  const tl = (x, y, w, h) => nb('tl', x, y, w, h, { events: (i.events || []).length ? i.events.slice() : C.events.slice(0, 5).map(e => e.id), border: 'thin' });
  const ed = (x, y, w, h) => nb('text', x, y, w, h, { html: edNoteHTML(i.editor), border: 'double', bg: 'paper', size: 15 });
  const mast = nb('mast', 0, 0, 12, 6, {});
  const line = y => nb('line', 0, y, 12, 1, {});
  const L = {
    alash: [mast, head(0, 6, 8, 3), text(0, 9, 8, 22), doc(8, 6, 4, 16), img(0, 8, 22, 4, 9), line(31), tl(0, 32, 12, 7), img(1, 0, 40, 4, 11), img(2, 4, 40, 4, 11), ed(8, 40, 4, 11)],
    time: [mast, tl(0, 6, 12, 8), line(14), head(0, 15, 7, 3), text(0, 18, 7, 20), doc(7, 15, 5, 15), img(0, 7, 30, 5, 8), ed(0, 39, 12, 7)],
    doc: [mast, doc(0, 6, 6, 24), head(6, 6, 6, 3), text(6, 9, 6, 21), line(30), tl(0, 31, 12, 7), img(0, 0, 39, 4, 10), img(1, 4, 39, 4, 10), ed(8, 39, 4, 10)],
    photo: [mast, img(0, 0, 6, 8, 18), img(1, 8, 6, 4, 9), img(2, 8, 15, 4, 9), head(0, 24, 12, 3), text(0, 27, 8, 16), ed(8, 27, 4, 16), tl(0, 44, 12, 7)]
  };
  return { blocks: L[tpl] || L.alash };
}
function blockInner(b, i, edit) {
  const ce = edit ? ' data-ed="1"' : '';
  switch (b.type) {
    case 'mast': return `<div class="bm"><div class="pt"><span>№${esc(i.no)} (арнайы оқу басылымы)</span><span>${esc(i.period)}</span></div><h1>${esc(i.name || 'Газет')}</h1><div class="ps">${esc(i.author || '')}${i.school ? ' · ' + esc(i.school) : ''}${i.published ? ' · ' + esc(i.published) : ''}</div></div>`;
    case 'head': return `<h2 class="bt"${ce}>${esc(b.text || 'Тақырып')}</h2>`;
    case 'text': return `<div class="bx pbody${b.cols > 1 ? ' c2' : ''}"${ce}>${clean(b.html) || '<p>Мәтін</p>'}</div>`;
    case 'quote': return `<blockquote class="bq"><span${ce} data-f="text">${esc(b.text || 'Дәйексөз мәтіні')}</span><footer${ce} data-f="author">${esc(b.author || '')}</footer></blockquote>`;
    case 'image': return safeSrc(b.src) ? `<figure class="bi"><img src="${esc(safeSrc(b.src))}" alt="${esc(b.cap)}" style="object-fit:${b.fit === 'contain' ? 'contain' : 'cover'}" draggable="false">${b.cap ? `<figcaption>${esc(b.cap)}</figcaption>` : ''}</figure>` : `<div class="bph">Сурет таңдалмаған${edit ? '<br><small>Оң жақтағы панельден сурет қосыңыз немесе файлды осында сүйреп әкеліңіз</small>' : ''}</div>`;
    case 'doc': { const d = docById(b.docId); if (!d) return '<div class="bph">Дерек таңдалмаған</div>';
      return `<div class="pd"><div class="pb-h">«Дерек сөйлейді»</div><div class="flap"><h3>${esc(d.title)}</h3><p class="small">${esc(d.date)} · ${esc(d.kind)}</p>${safeSrc(d.img) ? `<img src="${esc(safeSrc(d.img))}" alt="" class="dthumb" draggable="false">` : ''}<p class="small">${esc(d.outside)}</p><button class="btn sm" data-pdopen>Деректі ашу</button></div><div class="open"><div class="${d.type === 'quote' ? 'quote' : 'summary'}">${esc(d.text)}</div><div class="checks"><details><summary>Авторлық ұстаным</summary>${esc(d.stance)}</details><details><summary>Негізгі идея</summary>${esc(d.idea)}</details><details><summary>Тарихи маңызы</summary>${esc(d.sig)}</details></div></div></div>`; }
    case 'tl': { const ev = (b.events || []).map(evById).filter(Boolean).sort((a, c) => (parseInt(a.year) || 0) - (parseInt(c.year) || 0)); if (!ev.length) return '<div class="bph">Оқиғалар таңдалмаған</div>';
      return `<div class="ptl"><div class="pb-h">«Уақыт дөңгелегі»</div><div class="pt-line">${ev.map((e, n) => { const l = ev.length === 1 ? 50 : 4 + n * 92 / (ev.length - 1); return `<button class="${n ? '' : 'on'}" style="left:${l}%" data-pt="${n}" aria-label="${esc(e.year + ' ' + e.title)}"></button><span style="left:${l}%">${esc(e.year)}</span>`; }).join('')}</div><div class="pt-d">${ev.map((e, n) => `<div data-ptd="${n}" ${n ? 'hidden' : ''}><b>${esc(e.date)} — ${esc(e.title)}</b><p class="small" style="margin:4px 0 0">${esc(e.text)}</p></div>`).join('')}</div></div>`; }
    case 'post': { const a = postById(b.postId); if (!a) return '<div class="bph">Мақала таңдалмаған</div>';
      return `<div class="bpost"><div class="pb-h">${esc(a.rubric || 'Мақала')}</div>${safeSrc(a.cover) ? `<img src="${esc(safeSrc(a.cover))}" alt="" draggable="false">` : ''}<h3>${esc(a.title)}</h3><p class="small">${esc(a.lead)}</p><a href="#post-${esc(a.id)}" class="small">Толық оқу →</a></div>`; }
    case 'line': return '<div class="bl"><span>❦</span></div>';
  }
  return '';
}
function layoutHTML(i, edit) {
  const bl = (i.layout && i.layout.blocks) || [];
  const rows = bl.reduce((m, b) => Math.max(m, b.y + b.h), 0) + (edit ? 12 : 0);
  return `<div class="lay${edit ? ' edit' : ''}" id="${edit ? 'canvas' : ''}" style="grid-template-rows:repeat(${Math.max(rows, 10)},${ROW}px)">${bl.map(b => `<div class="blk b-${b.type} bd-${esc(b.border || 'none')} bg-${esc(b.bg || 'none')}${edit && bSel === b.id ? ' sel' : ''}" data-blk="${esc(b.id)}" style="grid-column:${b.x + 1}/span ${b.w};grid-row:${b.y + 1}/span ${b.h};z-index:${b.z || 1};text-align:${esc(b.align || 'left')};--fs:${b.size || 17}px;order:${b.y * 100 + b.x}">${blockInner(b, i, edit)}${edit ? '<i class="rz se" data-rz="se" title="Өлшемін өзгерту"></i><i class="rz e" data-rz="e"></i><i class="rz s" data-rz="s"></i><i class="mv" title="Жылжыту">✥</i>' : ''}</div>`).join('')}</div>`;
}
function viewBuilder(id) {
  const i = C.issues.find(x => x.id === id); if (!i) return `<div class="wrap"><p class="empty">Газет табылмады.</p></div>`;
  bId = id; if (!i.layout) i.layout = layoutFromTemplate(i, i.tpl);
  if (bSel && !blkById(bSel)) bSel = null;
  return `<div class="wrap wide">
  <div class="row" style="justify-content:space-between;margin-bottom:10px"><div><div class="pb-h">Редакторлық шеберхана · визуалды редактор</div><h1 style="margin:0">${esc(i.headline || i.name || 'Газет')}</h1></div>
  <div class="row"><span class="pill ${i.status === 'published' ? '' : 'ill'}">${i.status === 'published' ? 'Жарияланған' : 'Жоба'}</span>
   <button class="btn" data-a="bPublish">${i.status === 'published' ? 'Сақтау' : 'Басылымдар қорына жариялау'}</button>
   ${i.status === 'published' ? `<a class="btn ghost" href="#issue-${esc(i.id)}">Қарау</a>` : ''}<button class="btn danger" data-a="delIssue" data-id="${esc(i.id)}">Жою</button></div></div>
  <div class="bbar"><b>Қосу:</b>${['head', 'text', 'image', 'quote', 'doc', 'tl', 'post', 'line', 'mast'].map(t => `<button class="btn ghost sm" data-addb="${t}">+ ${BTYPES[t]}</button>`).join('')}
   <span class="sp"></span><button class="btn ghost sm" data-a="bUndo" ${hist.length ? '' : 'disabled'} title="Ctrl+Z">↶ Болдырмау</button><button class="btn ghost sm" data-a="bRedo" ${fut.length ? '' : 'disabled'} title="Ctrl+Y">↷ Қайтару</button>
   <button class="btn ghost sm" data-a="bTpl">Шаблонды ауыстыру</button></div>
  <p class="small muted" style="margin:6px 0 10px">Блокты сүйреп жылжытыңыз, оң жақ төменгі бұрышынан тартып өлшемін өзгертіңіз. Мәтінді өзгерту үшін екі рет басыңыз. Суретті компьютерден тікелей бетке сүйреп әкелуге болады.</p>
  <div class="bwrap"><div class="paper bpaper">${layoutHTML(i, true)}</div><aside class="insp sheet" id="insp">${inspHTML()}</aside></div></div>`;
}
function inspHTML() {
  const i = curIssue(); if (!i) return '';
  const b = bSel && blkById(bSel);
  const sel = (k, opts, v) => `<select data-bp="${k}">${opts.map(([a, l]) => `<option value="${esc(a)}" ${String(a) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  if (!b) return `<h3>Газет баптауы</h3><p class="small muted">Блокты басып таңдасаңыз, оның баптаулары осында шығады.</p>
    <label>Газет атауы<input type="text" data-ip="name" value="${esc(i.name)}"></label>
    <div class="two"><label>Нөмірі<input type="text" data-ip="no" value="${esc(i.no)}"></label><label>Кезеңі<input type="text" data-ip="period" value="${esc(i.period)}"></label></div>
    <label>Тақырыбы (тізімде көрінеді)<input type="text" data-ip="headline" value="${esc(i.headline)}"></label>
    <label>Қысқаша сипаттама<textarea data-ip="lead" rows="3">${esc(i.lead)}</textarea></label>
    <div class="two"><label>Авторы<input type="text" data-ip="author" value="${esc(i.author)}"></label><label>Мектеп, сынып<input type="text" data-ip="school" value="${esc(i.school)}"></label></div>`;
  const tb = [['bold', '<b>Қ</b>'], ['italic', '<i>К</i>'], ['underline', '<u>А</u>'], ['h2', 'Т1'], ['h3', 'Т2'], ['p', '¶'], ['blockquote', '❝'], ['insertUnorderedList', '•'], ['insertOrderedList', '1.'], ['link', '🔗'], ['removeFormat', '⌫']];
  let c = `<h3>${esc(BTYPES[b.type])}</h3>`;
  if (b.type === 'text' || b.type === 'head' || b.type === 'quote') {
    c += `<p class="small muted">Блокты екі рет басып, мәтінді тікелей өзгертіңіз.</p>`;
    if (b.type === 'text') c += `<div class="tb mini">${tb.map(([k, l]) => `<button type="button" data-bcmd="${k}">${l}</button>`).join('')}</div><label>Бағандар саны${sel('cols', [[1, '1'], [2, '2'], [3, '3']], b.cols || 1)}</label>`;
    if (b.type === 'quote') c += `<label>Дәйексөз<textarea data-bp="text" rows="3">${esc(b.text)}</textarea></label><label>Авторы<input type="text" data-bp="author" value="${esc(b.author)}"></label>`;
    if (b.type === 'head') c += `<label>Мәтіні<input type="text" data-bp="text" value="${esc(b.text)}"></label>`;
    c += `<label>Әріп өлшемі: <span id="fsv">${b.size || 17}</span>px<input type="range" min="12" max="${b.type === 'head' ? 80 : 32}" data-bp="size" value="${b.size || (b.type === 'head' ? 40 : 17)}"></label>
      <div class="row al">${[['left', '⯇ Сол'], ['center', 'Орта'], ['right', 'Оң ⯈'], ['justify', 'Ені']].map(([a, l]) => `<button class="btn ghost sm ${b.align === a ? 'on' : ''}" data-bal="${a}">${l}</button>`).join('')}</div>`;
  }
  if (b.type === 'image') c += `${safeSrc(b.src) ? `<img src="${esc(safeSrc(b.src))}" alt="" style="max-height:120px;width:auto;margin-bottom:8px">` : ''}
    <label>Компьютерден сурет<input type="file" accept="image/*" id="bimg"></label>
    <p class="small muted" style="margin:0 0 4px">немесе фотохроникадан:</p>
    <div class="picks sm">${C.photos.map(p => `<button type="button" class="pk ${p.src === b.src ? 'on' : ''}" data-bpick="${esc(p.id)}" title="${esc(p.title)}"><img src="${esc(safeSrc(p.src))}" alt="${esc(p.title)}"></button>`).join('')}</div>
    <label>Сурет астындағы жазу<input type="text" data-bp="cap" value="${esc(b.cap)}"></label>
    <label>Орналасуы${sel('fit', [['cover', 'Блокты толтыру (кесіледі)'], ['contain', 'Толық көрсету']], b.fit || 'cover')}</label>`;
  if (b.type === 'doc') c += `<label>Архив деректі${sel('docId', C.docs.map(d => [d.id, d.year + ' · ' + d.title]), b.docId)}</label>`;
  if (b.type === 'post') c += `<label>Мақала${sel('postId', [['', '—'], ...C.articles.map(a => [a.id, a.title || 'Атаусыз'])], b.postId)}</label><p class="small"><a href="#" data-a="newPost">+ Жаңа мақала жазу</a></p>`;
  if (b.type === 'tl') c += `<div class="picks">${evSorted().map(e => `<label><input type="checkbox" data-bev="${esc(e.id)}" ${(b.events || []).indexOf(e.id) >= 0 ? 'checked' : ''}> ${esc(e.year)} · ${esc(e.title)}</label>`).join('')}</div>`;
  if (b.type === 'mast') c += `<p class="small muted">Газет атауы мен нөмірін бос жерді басып, «Газет баптауы» панелінен өзгертіңіз.</p>`;
  c += `<h3 style="margin-top:14px">Безендіру</h3><div class="two"><label>Шекарасы${sel('border', BORDERS, b.border || 'none')}</label><label>Фоны${sel('bg', BGS, b.bg || 'none')}</label></div>
    <div class="two four"><label>Баған<input type="number" min="1" max="12" data-bpos="x" value="${b.x + 1}"></label><label>Жол<input type="number" min="1" data-bpos="y" value="${b.y + 1}"></label><label>Ені<input type="number" min="1" max="12" data-bpos="w" value="${b.w}"></label><label>Биіктігі<input type="number" min="1" data-bpos="h" value="${b.h}"></label></div>
    <div class="row" style="margin-top:8px"><button class="btn ghost sm" data-a="bFit">Биіктікті мәтінге сәйкестеу</button><button class="btn ghost sm" data-a="bUp">Алдыға</button><button class="btn ghost sm" data-a="bDown">Артқа</button><button class="btn ghost sm" data-a="bDup">Көшірме</button><button class="btn danger sm" data-a="bDel">Жою</button></div>`;
  return c;
}
function bSnap() { const i = curIssue(); hist.push(JSON.stringify(i.layout.blocks)); if (hist.length > 60) hist.shift(); fut = []; }
function bRender(insp) {
  const i = curIssue(); if (!i) return;
  const cv = $('#canvas'); if (cv) cv.outerHTML = layoutHTML(i, true);
  if (insp !== false && $('#insp')) $('#insp').innerHTML = inspHTML();
  $$('[data-a="bUndo"]').forEach(x => x.disabled = !hist.length); $$('[data-a="bRedo"]').forEach(x => x.disabled = !fut.length);
  markOverflow();
}
function markOverflow() { $$('#canvas .blk').forEach(el => { const inner = el.firstElementChild; el.classList.toggle('over', !!inner && inner.scrollHeight > el.clientHeight + 4); }); }
function bPlace(el, b) { el.style.gridColumn = `${b.x + 1}/span ${b.w}`; el.style.gridRow = `${b.y + 1}/span ${b.h}`; const cv = $('#canvas'); const rows = curIssue().layout.blocks.reduce((m, x) => Math.max(m, x.y + x.h), 0) + 12; cv.style.gridTemplateRows = `repeat(${rows},${ROW}px)`; }
function bSelect(id) { bSel = id; $$('#canvas .blk').forEach(el => el.classList.toggle('sel', el.dataset.blk === id)); $('#insp').innerHTML = inspHTML(); }
function bAdd(type, extra) {
  const i = curIssue(), bl = i.layout.blocks, y = bl.reduce((m, b) => Math.max(m, b.y + b.h), 0);
  const size = { head: [12, 3], text: [6, 12], image: [4, 10], quote: [6, 5], doc: [4, 16], tl: [12, 7], post: [4, 12], line: [12, 1], mast: [12, 6] }[type];
  const o = { head: { text: 'Жаңа тақырып', size: 36 }, text: { html: '<p>Жаңа мәтін. Екі рет басып өзгертіңіз.</p>' }, quote: { text: 'Дәйексөз мәтіні', author: '', size: 20, bg: 'paper' }, image: { src: '', cap: '', fit: 'cover', border: 'frame' }, doc: { docId: C.docs[0] && C.docs[0].id, border: 'double', bg: 'paper' }, tl: { events: C.events.slice(0, 5).map(e => e.id), border: 'thin' }, post: { postId: C.articles[0] && C.articles[0].id, border: 'thin' } }[type] || {};
  bSnap(); const b = nb(type, 0, y, size[0], size[1], Object.assign(o, extra || {})); b.z = bl.reduce((m, x) => Math.max(m, x.z || 1), 1); bl.push(b); bSel = b.id; touch(); bRender();
  const el = $(`#canvas [data-blk="${b.id}"]`); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  return b;
}
function bEndEdit(el) {
  const blkEl = el.closest('[data-blk]'), b = blkById(blkEl && blkEl.dataset.blk); el.removeAttribute('contenteditable');
  if (!b) return;
  bSnap();
  if (b.type === 'text') b.html = clean(el.innerHTML);
  else if (b.type === 'head') b.text = el.textContent.trim();
  else if (b.type === 'quote') b[el.dataset.f] = el.textContent.trim();
  touch(); if ($('#insp')) $('#insp').innerHTML = inspHTML(); markOverflow();
}
document.addEventListener('dblclick', e => {
  const blkEl = e.target.closest && e.target.closest('#canvas [data-blk]'); if (!blkEl) return;
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const t = (hit && hit.closest('[data-ed]') && blkEl.contains(hit.closest('[data-ed]')) ? hit.closest('[data-ed]') : null) || blkEl.querySelector('[data-ed]'); if (!t) return;
  t.setAttribute('contenteditable', 'true'); t.focus();
  t.addEventListener('blur', () => bEndEdit(t), { once: true });
});
document.addEventListener('pointerdown', e => {
  const cv = e.target.closest('#canvas'); if (!cv) return;
  if (e.target.closest('[contenteditable="true"]')) return;
  const el = e.target.closest('[data-blk]');
  if (!el) { if (bSel) bSelect(null); return; }
  if (e.button && e.button !== 0) return;
  const b = blkById(el.dataset.blk); if (bSel !== b.id) bSelect(b.id);
  if (e.target.closest('button,a,summary,details')) return;
  const r = cv.getBoundingClientRect(), colW = (r.width - GAP * (COLS - 1)) / COLS;
  bDrag = { b, el, mode: e.target.dataset.rz || 'move', sx: e.clientX, sy: e.clientY, ox: b.x, oy: b.y, ow: b.w, oh: b.h, colW, moved: false, snap: JSON.stringify(curIssue().layout.blocks) };
  try { el.setPointerCapture(e.pointerId); } catch (er) {}
  e.preventDefault();
});
document.addEventListener('pointermove', e => {
  if (!bDrag) return;
  const d = bDrag, b = d.b, dx = Math.round((e.clientX - d.sx) / (d.colW + GAP)), dy = Math.round((e.clientY - d.sy) / (ROW + GAP));
  if (d.mode === 'move') { b.x = Math.min(Math.max(0, d.ox + dx), COLS - b.w); b.y = Math.max(0, d.oy + dy); }
  else { if (d.mode !== 's') b.w = Math.min(Math.max(1, d.ow + dx), COLS - b.x); if (d.mode !== 'e') b.h = Math.max(1, d.oh + dy); }
  if (b.x !== d.ox || b.y !== d.oy || b.w !== d.ow || b.h !== d.oh) { d.moved = true; d.el.classList.add('drag'); }
  bPlace(d.el, b);
});
document.addEventListener('pointerup', () => {
  if (!bDrag) return; const d = bDrag; bDrag = null; d.el.classList.remove('drag');
  if (d.moved) { hist.push(d.snap); fut = []; touch(); $('#insp').innerHTML = inspHTML(); $$('[data-a="bUndo"]').forEach(x => x.disabled = false); markOverflow(); }
});
document.addEventListener('dragover', e => { if (e.target.closest && e.target.closest('#canvas')) { e.preventDefault(); $('#canvas').classList.add('dropping'); } });
document.addEventListener('dragleave', e => { if (e.target.id === 'canvas') e.target.classList.remove('dropping'); });
document.addEventListener('drop', e => {
  const cv = e.target.closest && e.target.closest('#canvas'); if (!cv) return; e.preventDefault(); cv.classList.remove('dropping');
  const fs = Array.from(e.dataTransfer.files || []).filter(f => /^image\//.test(f.type)); if (!fs.length) return;
  const tgt = e.target.closest('[data-blk]'), tb = tgt && blkById(tgt.dataset.blk);
  fs.forEach((f, n) => compress(f).then(u => { if (n === 0 && tb && tb.type === 'image') { bSnap(); tb.src = u; touch(); bRender(); } else bAdd('image', { src: u, cap: f.name.replace(/\.[^.]+$/, '') }); }));
});
document.addEventListener('keydown', e => {
  if (!$('#canvas') || e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); A.bUndo(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); A.bRedo(); }
  else if (bSel && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); A.bDel(); }
  else if (bSel && /^Arrow/.test(e.key)) {
    e.preventDefault(); const b = blkById(bSel); bSnap();
    if (e.key === 'ArrowLeft') b.x = Math.max(0, b.x - 1); if (e.key === 'ArrowRight') b.x = Math.min(COLS - b.w, b.x + 1);
    if (e.key === 'ArrowUp') b.y = Math.max(0, b.y - 1); if (e.key === 'ArrowDown') b.y++;
    touch(); bRender();
  }
});
Object.assign(A, {
  bPublish() { const i = curIssue(); if (!i.headline) { toast('Оң жақтағы «Газет баптауы» панелінде газет тақырыбын жазыңыз.'); bSelect(null); return; } if (i.status !== 'published') { i.status = 'published'; i.published = today(); } changed(); location.hash = 'issue-' + i.id; toast('Газет басылымдар қорында.'); },
  bUndo() { const i = curIssue(); if (!hist.length) return; fut.push(JSON.stringify(i.layout.blocks)); i.layout.blocks = JSON.parse(hist.pop()); touch(); bRender(); },
  bRedo() { const i = curIssue(); if (!fut.length) return; hist.push(JSON.stringify(i.layout.blocks)); i.layout.blocks = JSON.parse(fut.pop()); touch(); bRender(); },
  bDel() { const i = curIssue(); bSnap(); i.layout.blocks = i.layout.blocks.filter(b => b.id !== bSel); bSel = null; touch(); bRender(); },
  bDup() { const b = blkById(bSel); bSnap(); const c = JSON.parse(JSON.stringify(b)); c.id = 'k' + uid(); c.y = b.y + b.h; curIssue().layout.blocks.push(c); bSel = c.id; touch(); bRender(); },
  bUp() { const b = blkById(bSel); bSnap(); b.z = (b.z || 1) + 1; touch(); bRender(); },
  bDown() { const b = blkById(bSel); bSnap(); b.z = Math.max(0, (b.z || 1) - 1); touch(); bRender(); },
  bFit() { const el = $(`#canvas [data-blk="${bSel}"]`), b = blkById(bSel); if (!el) return; const inner = el.firstElementChild, need = inner.scrollHeight + 16; bSnap(); b.h = Math.max(1, Math.ceil((need + GAP) / (ROW + GAP))); touch(); bRender(); },
  bTpl() {
    openModal(`<h2>Шаблонды ауыстыру</h2><p>Блоктардың орны таңдалған шаблон бойынша қайта құрылады. Мәтіндер газет баптауындағы мазмұннан алынады; қолмен қосқан блоктар жойылады (кейін «Болдырмау» арқылы қайтаруға болады).</p><div class="tpls">${TPL.map(t => `<button class="tpl" data-retpl="${t.id}">${tplMini(t)}<b>${esc(t.name)}</b></button>`).join('')}</div>`);
  }
});

/* ---------- login & settings ---------- */
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
function loginModal() {
  openModal(`<h2>Әкімшінің кіруі</h2><p class="small muted">Сайтты көру үшін кіру қажет емес. Бұл тек сайтты басқаратын әкімшіге арналған.</p>
  <form class="form" id="lf"><label>Логин${SB ? ' (admin немесе email)' : ''}<input type="text" name="u" autocomplete="username" required></label><label>Құпиясөз<input type="password" name="p" autocomplete="current-password" required></label><p class="err" id="lerr"></p><button class="btn" type="submit">Кіру</button></form>`, true);
  $('#lf').addEventListener('submit', async e => {
    e.preventDefault(); const fd = new FormData(e.target);
    if (SB) {
      let u = String(fd.get('u')).trim(); if (u.indexOf('@') < 0 && CFG.adminEmail) u = CFG.adminEmail;
      $('#lerr').textContent = 'Тексерілуде…';
      try { await sbAuth({ email: u, password: String(fd.get('p')) }, 'password'); }
      catch (er) { $('#lerr').textContent = er.status === 400 ? 'Логин немесе құпиясөз қате.' : 'Байланыс қатесі. Интернетті тексеріңіз.'; return; }
      ADMIN = true;
      const w = ls.get(K.work, null); if (w) { C = w; normalize(); dirty = true; scheduleSave(); }
      closeModal(); renderChrome(); route(); toast('Әкімші режимі қосылды. Өзгерістер автоматты түрде сақталады.'); return;
    }
    if (await sha(`${fd.get('u').trim()}:${fd.get('p')}`) !== PASS_HASH) { $('#lerr').textContent = 'Логин немесе құпиясөз қате.'; return; }
    sessionStorage.setItem(K.admin, '1'); ADMIN = true;
    const w = ls.get(K.work, null); if (w) { C = w; normalize(); dirty = true; }
    closeModal(); renderChrome(); route(); toast('Әкімші режимі қосылды');
    if (!ghCfg().token) setTimeout(() => toast('Өзгерістерді сайтқа жариялау үшін «Баптаулар» бөлімінде GitHub токенін енгізіңіз.', 6000), 3400);
  });
}
function ghCfg() {
  const s = ls.get(K.gh, {});
  if (!s.owner) { const m = location.hostname.match(/^([^.]+)\.github\.io$/); s.owner = m ? m[1] : 'informatikkz'; }
  if (!s.repo) { const seg = location.pathname.split('/').filter(Boolean)[0]; s.repo = (location.hostname.endsWith('github.io') && seg && !seg.includes('.')) ? seg : 'baspa'; }
  s.branch = s.branch || 'main'; return s;
}
function settingsModal() {
  const g = ghCfg();
  openModal(`<h2>Баптаулар</h2>
  <form class="form" id="sf">
    <h3>Сайт</h3>
    <label>Атауы<input type="text" name="title" value="${esc(C.site.title)}"></label>
    <label>Тақырыбы<input type="text" name="tagline" value="${esc(C.site.tagline)}"></label>
    <label>Ұраны<input type="text" name="motto" value="${esc(C.site.motto)}"></label>
    <label>Платформа туралы<textarea name="about">${esc(C.site.about)}</textarea></label>
    ${SB ? '' : `    <h3>GitHub-қа жариялау</h3>
    <p class="small">Өзгерістерді барлық көрушіге шығару үшін GitHub токені бір рет керек. Токен тек осы браузерде сақталады.</p>
    <ol class="small" style="padding-left:20px">
      <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Токен жасау бетін</a> ашыңыз (GitHub-қа кірген болуыңыз керек).</li>
      <li><i>Token name</i>: BASPA. <i>Expiration</i>: 1 жыл (немесе қалауыңызша).</li>
      <li><i>Resource owner</i>: <b>${esc(g.owner)}</b>. <i>Repository access</i>: Only select repositories → <b>${esc(g.repo)}</b>.</li>
      <li><i>Permissions → Repository permissions → Contents</i>: <b>Read and write</b>.</li>
      <li><i>Generate token</i> басып, шыққан кодты (github_pat_…) төмендегі «Токен» өрісіне қойыңыз.</li>
    </ol>
    <div class="two"><label>Иесі (owner)<input type="text" name="owner" value="${esc(g.owner)}"></label><label>Репозиторий<input type="text" name="repo" value="${esc(g.repo)}"></label></div>
    <div class="two"><label>Тармақ (branch)<input type="text" name="branch" value="${esc(g.branch)}"></label><label>Токен<input type="password" name="token" value="${esc(g.token || '')}" autocomplete="off"></label></div>
    <p id="tokres" class="small"></p>
`}
    <div class="row"><button class="btn" type="submit">Сақтау</button>${SB ? '' : '<button class="btn ghost" type="button" id="toktest">Токенді тексеру</button>'}<button class="btn ghost" type="button" data-close>Жабу</button></div>
  </form>`);
  if ($('#toktest')) $('#toktest').onclick = async () => {
    const f = new FormData($('#sf')), r = $('#tokres');
    ls.set(K.gh, { owner: f.get('owner').trim(), repo: f.get('repo').trim(), branch: f.get('branch').trim() || 'main', token: f.get('token').trim() });
    r.textContent = 'Тексерілуде…';
    try { const x = await gh(''); r.textContent = x.permissions && x.permissions.push ? '✓ Токен жұмыс істейді, жазу құқығы бар.' : '✗ Токен репозиторийді көреді, бірақ жазу құқығы жоқ (Contents: Read and write қажет).'; }
    catch (e) { r.textContent = e.status === 401 ? '✗ Токен жарамсыз.' : e.status === 404 ? '✗ Токен бұл репозиторийге қол жеткізе алмайды.' : '✗ Тексеру сәтсіз: ' + e.message; }
  };
  $('#sf').addEventListener('submit', e => {
    e.preventDefault(); const f = new FormData(e.target);
    const site = { ...C.site, title: f.get('title').trim(), tagline: f.get('tagline').trim(), motto: f.get('motto').trim(), about: f.get('about').trim() };
    if (JSON.stringify(site) !== JSON.stringify(C.site)) { C.site = site; changed(); }
    if (!SB) ls.set(K.gh, { owner: f.get('owner').trim(), repo: f.get('repo').trim(), branch: f.get('branch').trim() || 'main', token: f.get('token').trim() });
    closeModal(); renderChrome(); route(); toast('Баптаулар сақталды');
  });
}

/* ---------- GitHub publishing ---------- */
const b64 = s => { const b = typeof s === 'string' ? new TextEncoder().encode(s) : s; let x = ''; for (let i = 0; i < b.length; i += 0x8000) x += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(x); };
async function gh(path, opt = {}) {
  const g = ghCfg();
  const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}${path ? '/' + path : ''}`, { ...opt, headers: { Authorization: 'Bearer ' + g.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (!r.ok) { const t = await r.text(); const err = new Error(r.status + ': ' + t.slice(0, 160)); err.status = r.status; throw err; }
  return r.status === 204 ? null : r.json();
}
async function putFile(path, content64, msg) {
  const g = ghCfg(); let sha;
  try { sha = (await gh(`contents/${path}?ref=${encodeURIComponent(g.branch)}`)).sha; } catch (e) { if (e.status !== 404) throw e; }
  return gh(`contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: msg, content: content64, branch: g.branch, ...(sha ? { sha } : {}) }) });
}
async function publishToGitHub() {
  const g = ghCfg();
  if (!g.token) { settingsModal(); toast('Алдымен GitHub токенін енгізіңіз.'); return; }
  openModal(`<h2>Сайтқа жариялау</h2><p id="pst">Дайындалуда…</p>`, true);
  const st = t => { const e = $('#pst'); if (e) e.textContent = t; };
  try {
    const data = clone(C); const imgs = [];
    const RX = /data:image\/(\w+);base64,([A-Za-z0-9+\/=]+)/g;
    const walk = o => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') for (const k in o) { const v = o[k]; if (typeof v === 'string' && v.indexOf('data:image/') >= 0) imgs.push([o, k]); else walk(v); } };
    walk(data);
    let total = 0, done = 0; imgs.forEach(([o, k]) => total += (o[k].match(RX) || []).length);
    for (const [o, k] of imgs) {
      const found = o[k].match(RX) || [];
      for (const uri of found) {
        st(`Суреттер жүктелуде: ${++done} / ${total}`);
        const m = uri.match(/^data:image\/(\w+);base64,(.*)$/);
        const p = `img/u/${uid()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
        await putFile(p, m[2], 'BASPA AI: сурет қосылды'); o[k] = o[k].split(uri).join(p);
      }
    }
    st('Мазмұн сақталуда…');
    await putFile('data/content.json', b64(JSON.stringify(data, null, 2)), 'BASPA AI: мазмұн жаңартылды');
    C = data; PUB = clone(data); ls.set(K.base, data); ls.del(K.work); dirty = false;
    renderChrome(); route();
    $('#mbody').innerHTML = `<h2>Жарияланды</h2><p>Өзгерістер GitHub-қа сақталды. Сайт 1–2 минут ішінде жаңарады.</p><button class="btn" data-close>Жабу</button>`;
  } catch (e) {
    const msg = e.status === 401 ? 'Токен жарамсыз немесе мерзімі өткен.' : e.status === 403 || e.status === 404 ? 'Токенге осы репозиторийге жазу құқығы берілмеген немесе репозиторий атауы қате.' : e.status === 409 ? 'Қақтығыс: бетті жаңартып, қайта көріңіз.' : 'Желі қатесі немесе GitHub жауап бермеді.';
    $('#mbody').innerHTML = `<h2>Жариялау сәтсіз</h2><p class="err">${esc(msg)}</p><p class="small muted">${esc(e.message)}</p><p class="small">Өзгерістер осы браузерде сақталған, жоғалмайды.</p><div class="row"><button class="btn" data-a="settings">Баптаулар</button><button class="btn ghost" data-close>Жабу</button></div>`;
  }
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('#loginBtn')) return loginModal();
  if (t.closest('#outBtn') && SB) { const go = () => { const tk = ls.get(K.sess, null); if (tk) fetch(SB.url + '/auth/v1/logout', { method: 'POST', headers: { apikey: SB.key, Authorization: 'Bearer ' + tk.at } }).catch(() => {}); ls.del(K.sess); ADMIN = false; renderChrome(); route(); toast('Шықтыңыз'); }; if (dirty) saveNow().then(go); else go(); return; }
  if (t.closest('#outBtn')) { sessionStorage.removeItem(K.admin); ADMIN = false; C = clone(PUB); normalize(); dirty = false; renderChrome(); route(); toast(ls.get(K.work, null) ? 'Шықтыңыз. Жарияланбаған өзгерістер осы браузерде сақталды.' : 'Шықтыңыз'); return; }
  if (t.closest('#setBtn') || t.closest('[data-a="settings"]')) return settingsModal();
  const a = t.closest('[data-a]');
  if (a && A[a.dataset.a]) { e.preventDefault(); return A[a.dataset.a](a.dataset.id, a.dataset.n != null ? Number(a.dataset.n) : undefined); }
  const doc = t.closest('[data-doc]'); if (doc && !t.closest('label,button')) return docModal(doc.dataset.doc);
  const zm = t.closest('[data-zoom]'); if (zm) { openModal(`<img src="${esc(zm.getAttribute('src'))}" alt="" style="width:100%;height:auto">`); return; }
  const od = t.closest('[data-opendoc]'); if (od) { e.preventDefault(); return docModal(od.dataset.opendoc); }
  const gd = t.closest('[data-godoc]'); if (gd) { anDoc = gd.dataset.godoc; anOpen = true; closeModal(); if (location.hash.slice(1) === gd.getAttribute('href').slice(1)) { e.preventDefault(); route(); } return; }
  const ge = t.closest('[data-goev]'); if (ge) { tlActive = ge.dataset.goev; closeModal(); if (location.hash.slice(1) === ge.getAttribute('href').slice(1)) { e.preventDefault(); route(); } return; }
  const ev = t.closest('[data-ev]'); if (ev) { tlActive = ev.dataset.ev; renderTimeline(); return; }
  const es = t.closest('[data-evstep]'); if (es) { const l = evSorted(), i = l.findIndex(x => x.id === tlActive); tlActive = l[(i + Number(es.dataset.evstep) + l.length) % l.length].id; renderTimeline(); return; }
  const an = t.closest('[data-an]'); if (an) { anDoc = an.dataset.an; anOpen = false; $$('[data-an]').forEach(b => b.classList.toggle('on', b === an)); renderBook(); return; }
  if (t.closest('[data-book]')) { anOpen = !anOpen; renderBook(); return; }
  if (t.closest('[data-copynotes]')) { const d = docById(anDoc), n = ls.get(K.notes, {})[anDoc] || {}; const s = `${d.title}\n\nТранскрипция: ${n.tr || ''}\nАвторлық ұстаным: ${n.stance || ''}\nНегізгі идея: ${n.idea || ''}\nТарихи маңызы: ${n.sig || ''}\nДәлел: ${n.evidence || ''}\nСалыстыру: ${n.cmp || ''}`; navigator.clipboard.writeText(s).then(() => toast('Талдау көшірілді'), () => toast('Көшіру мүмкін болмады')); return; }
  const ph = t.closest('[data-ph]'); if (ph && !t.closest('.adm')) return photoModal(ph.dataset.ph);
  const adm = t.closest('[data-adm]'); if (adm) { admTab = adm.dataset.adm; route(); return; }
  const dz = t.closest('[data-design]'); if (dz) { const a = postById(postId); a.design = dz.dataset.design; $$('[data-design]').forEach(b => b.classList.toggle('on', b === dz)); changed(); renderPostPreview(); return; }
  const cmd = t.closest('[data-cmd]'); if (cmd) { e.preventDefault(); rteCmd(cmd.dataset.cmd); return; }
  const nt = t.closest('[data-newtpl]'); if (nt) { const i = blankIssue(nt.dataset.newtpl); i.photos = C.photos.slice(0, 3).map(p => p.id); i.doc = (C.docs.find(d => d.img) || C.docs[0] || {}).id || ''; i.layout = layoutFromTemplate(i, i.tpl); C.issues.push(i); changed(); location.hash = 'build-' + i.id; return; }
  const rt = t.closest('[data-retpl]'); if (rt) { const i = curIssue(); bSnap(); i.tpl = rt.dataset.retpl; const keepPh = i.layout.blocks.filter(b => b.type === 'image' && b.src); i.layout = layoutFromTemplate(i, i.tpl); let n = 0; i.layout.blocks.forEach(b => { if (b.type === 'image' && keepPh[n]) { b.src = keepPh[n].src; b.cap = keepPh[n].cap; n++; } }); bSel = null; closeModal(); touch(); bRender(); return; }
  const ab = t.closest('[data-addb]'); if (ab) { bAdd(ab.dataset.addb); return; }
  const bal = t.closest('[data-bal]'); if (bal) { const b = blkById(bSel); bSnap(); b.align = bal.dataset.bal; touch(); bRender(); return; }
  const bpk = t.closest('[data-bpick]'); if (bpk) { const b = blkById(bSel), p = phById(bpk.dataset.bpick); bSnap(); b.src = p.src; b.cap = p.title + (p.period ? ', ' + p.period : ''); touch(); bRender(); return; }
  const bc = t.closest('[data-bcmd]'); if (bc) { e.preventDefault(); const ed = $('#canvas [contenteditable="true"]'); if (!ed) { toast('Алдымен мәтін блогын екі рет басып, мәтінді белгілеңіз.'); return; } const c = bc.dataset.bcmd; if (['h2', 'h3', 'p', 'blockquote'].indexOf(c) >= 0) document.execCommand('formatBlock', false, c.toUpperCase()); else if (c === 'link') { const u = window.prompt('Сілтеме (https://…)', 'https://'); if (u && /^https?:\/\//i.test(u)) document.execCommand('createLink', false, u); } else document.execCommand(c, false, null); return; }
  const stp = t.closest('[data-settpl]'); if (stp) { const i = C.issues.find(x => x.id === edId); i.tpl = stp.dataset.settpl; $$('[data-settpl]').forEach(b => b.classList.toggle('on', b === stp)); changed(); renderPreview(); return; }
  const po = t.closest('[data-pdopen]'); if (po) { po.closest('.pd').classList.add('op'); return; }
  const pt = t.closest('[data-pt]'); if (pt) { const box = pt.closest('.ptl'); $$('[data-pt]', box).forEach(b => b.classList.toggle('on', b === pt)); $$('[data-ptd]', box).forEach(d => d.hidden = d.dataset.ptd !== pt.dataset.pt); return; }
  const pp = t.closest('[data-pp]'); if (pp) { const sc = $('.sc', pp.closest('.pp')); sc.scrollBy({ left: Number(pp.dataset.pp) * sc.clientWidth, behavior: 'smooth' }); return; }
});
document.addEventListener('mousedown', e => { if (e.target.closest('[data-cmd],[data-bcmd]')) e.preventDefault(); });
document.addEventListener('paste', e => {
  if (!e.target.closest || !e.target.closest('#rte')) return;
  const cd = e.clipboardData; if (!cd) return;
  const h = cd.getData('text/html'), t = cd.getData('text/plain');
  e.preventDefault();
  if (h) document.execCommand('insertHTML', false, clean(h));
  else document.execCommand('insertHTML', false, t.split(/\n\s*\n/).map(x => '<p>' + esc(x).replace(/\n/g, '<br>') + '</p>').join(''));
  rteSync();
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-ev],[data-doc],[data-ph]')) { e.preventDefault(); e.target.click(); }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && $('#evcard') && !e.target.matches('input,textarea,select')) { const b = $(`[data-evstep="${e.key === 'ArrowLeft' ? -1 : 1}"]`); if (b) b.click(); }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'aq') { arch.q = t.value; renderDocs(); return; }
  if (t.dataset.note) { const all = ls.get(K.notes, {}); (all[anDoc] = all[anDoc] || {})[t.dataset.note] = t.value; ls.set(K.notes, all); return; }
  if (t.dataset.ip && bId) { const i = curIssue(); i[t.dataset.ip] = t.value; touch(); clearTimeout(rteTimer); rteTimer = setTimeout(() => bRender(false), 300); return; }
  if (t.dataset.bp && bSel) { const b = blkById(bSel); if (!t._snap) { bSnap(); t._snap = 1; } b[t.dataset.bp] = t.type === 'range' || t.dataset.bp === 'cols' ? Number(t.value) : t.value; if ($('#fsv') && t.dataset.bp === 'size') $('#fsv').textContent = t.value; touch(); clearTimeout(rteTimer); rteTimer = setTimeout(() => bRender(false), 150); return; }
  if (t.dataset.bpos && bSel) { const b = blkById(bSel), v = parseInt(t.value, 10); if (isNaN(v)) return; bSnap(); const k = t.dataset.bpos; if (k === 'x') b.x = Math.min(Math.max(0, v - 1), COLS - b.w); if (k === 'y') b.y = Math.max(0, v - 1); if (k === 'w') b.w = Math.min(Math.max(1, v), COLS - b.x); if (k === 'h') b.h = Math.max(1, v); touch(); bRender(false); return; }
  if (t.dataset.p && postId) { const a = postById(postId); a[t.dataset.p] = t.value; touch(); clearTimeout(rteTimer); rteTimer = setTimeout(renderPostPreview, 250); return; }
  if (t.id === 'rte') { clearTimeout(rteTimer); rteTimer = setTimeout(rteSync, 400); return; }
  if (t.dataset.k && edId) { const i = C.issues.find(x => x.id === edId); setPath(i, t.dataset.k, t.value); touch(); clearTimeout(pvTimer); pvTimer = setTimeout(renderPreview, 250); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'ak') { arch.kind = t.value; renderDocs(); return; }
  if (t.dataset.cmp) { const id = t.dataset.cmp; arch.cmp = t.checked ? [...arch.cmp.filter(x => x !== id), id].slice(-2) : arch.cmp.filter(x => x !== id); renderDocs(); return; }
  if (t.dataset.pick && edId) { const i = C.issues.find(x => x.id === edId), k = t.dataset.pick; i[k] = t.checked ? [...new Set([...i[k], t.value])] : i[k].filter(x => x !== t.value); changed(); renderPreview(); return; }
  if (t.dataset.bp && bSel && t.tagName === 'SELECT') { const b = blkById(bSel); bSnap(); b[t.dataset.bp] = t.dataset.bp === 'cols' ? Number(t.value) : t.value; touch(); bRender(); return; }
  if (t.dataset.bev && bSel) { const b = blkById(bSel); bSnap(); b.events = t.checked ? (b.events || []).concat(t.dataset.bev) : (b.events || []).filter(x => x !== t.dataset.bev); touch(); bRender(false); return; }
  if (t.id === 'bimg' && t.files[0] && bSel) { compress(t.files[0]).then(u => { const b = blkById(bSel); bSnap(); b.src = u; if (!b.cap) b.cap = t.files[0].name.replace(/\.[^.]+$/, ''); touch(); bRender(); }, () => toast('Суретті оқу мүмкін болмады')); return; }
  if (t.id === 'pcover' && t.files[0]) { compress(t.files[0]).then(u => { postById(postId).cover = u; changed(); route(); }, () => toast('Суретті оқу мүмкін болмады')); return; }
  if (t.id === 'rteimg' && t.files[0]) { compress(t.files[0], 1000).then(u => { $('#rte').focus(); document.execCommand('insertImage', false, u); rteSync(); t.value = ''; }, () => toast('Суретті оқу мүмкін болмады')); return; }
  if (t.dataset.pcv) { const p = phById(t.dataset.pcv); postById(postId).cover = p.src; changed(); route(); return; }
  if (t.id === 'fromPost' && t.value && edId) { const a = postById(t.value), i = C.issues.find(x => x.id === edId); i.headline = a.title; i.lead = a.lead; i.body = htmlText(a.body); if (!i.author) i.author = a.author; changed(); route(); return; }
  if (t.tagName === 'SELECT' && t.dataset.k && edId) { const i = C.issues.find(x => x.id === edId); setPath(i, t.dataset.k, t.value); changed(); renderPreview(); }
});

try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) {}
load();
})();
