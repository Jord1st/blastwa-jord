// #BlastWA_Jord v5.1 — website panel (GitHub Pages + Firebase) dengan workspace & multi akun
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut,
  setPersistence, browserLocalPersistence, browserSessionPersistence,
  createUserWithEmailAndPassword, sendPasswordResetEmail, updatePassword,
  reauthenticateWithCredential, EmailAuthProvider, inMemoryPersistence,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, onSnapshot, setDoc, getDoc, getDocs, deleteDoc, collection, query, orderBy, limit,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = getFirestore(fb);
const MASTER_EMAIL = 'jordan@gmail.com';

const $ = (id) => document.getElementById(id);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const J = (v, d) => { try { return v ? JSON.parse(v) : d; } catch { return d; } };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isMobile = () => matchMedia('(max-width: 760px)').matches;
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const today = () => new Date().toLocaleDateString('sv');
const hourKey = () => today() + ' ' + String(new Date().getHours()).padStart(2, '0');

// ---------- dokumen Firestore (per workspace) ----------
let curWS = null;                 // id workspace yang sedang dibuka
let R = {};
const IMG = (id) => doc(db, 'ws', curWS, 'img', id);
const HISTDOC = (id) => doc(db, 'ws', curWS, 'hist', id);
function setRefs(ws) {
  curWS = ws;
  R = {
    control: doc(db, 'ws', ws, 'd', 'control'),
    job: doc(db, 'ws', ws, 'd', 'job'),
    run: doc(db, 'ws', ws, 'd', 'run'),
    status: doc(db, 'ws', ws, 'd', 'status'),
    lists: doc(db, 'ws', ws, 'd', 'lists'),
  };
}

const DEF = {
  dmin: 30, dmax: 70, restEveryMin: 20, restEveryMax: 30, restMinMin: 5, restMinMax: 15,
  perHour: 60, daily: 200, workOn: true, workStart: '09:00', workEnd: '22:00',
  typing: true, dedupe: true, requirePanel: true,
  notifChrome: true, notifHP: true, sound: true, remindMin: 10,
  autoSave: false, saveMode: 'wa',
};
const PRESETS = {
  aman: { dmin: 60, dmax: 120, restEveryMin: 15, restEveryMax: 20, restMinMin: 10, restMinMax: 20, perHour: 30, daily: 50 },
  normal: { dmin: 30, dmax: 70, restEveryMin: 20, restEveryMax: 30, restMinMin: 5, restMinMax: 15, perHour: 60, daily: 200 },
  cepat: { dmin: 20, dmax: 40, restEveryMin: 30, restEveryMax: 40, restMinMin: 3, restMinMax: 8, perHour: 100, daily: 300 },
};

let S = { ...DEF };            // pengaturan
let job = null, run = null, status = {}, lists = { templates: [], blacklist: [], draft: {} };
let hist = [];
let draft = { list: '', template: '', name: '', mode: 'text', images: [] };
let unsub = [];                // langganan data workspace yang sedang dibuka
let unsubG = [];               // langganan global (profil, daftar workspace, dashboard)
let view = 'kontak', filter = 'all', q = '', viewingHist = null;
let pvIndex = 0;
const fullImg = new Map();
let vault = new Map();          // Brankas: nomor yang pernah berhasil di-blast

// ---------- akun & workspace ----------
let me = null;                 // { uid, email, role, ws, active }
let wsList = [];               // [{ id, name, mode }]
let users = [];                // khusus master
const summaries = {};          // ringkasan per workspace untuk dashboard
const isMaster = () => !!me && me.role === 'master';
const canEdit = () => !!me && (me.role === 'master' || me.role === 'admin');
const wsInfo = (id) => wsList.find((w) => w.id === id) || { id, name: id, mode: 'open' };
const isMemberOf = (id) => !!me && me.ws === id;

// ================= TOAST =================
let tT;
function toast(t, err) {
  const el = $('toast'); el.textContent = t; el.className = 'show' + (err ? ' err' : '');
  clearTimeout(tT); tT = setTimeout(() => (el.className = ''), 3800);
}

// ================= LOGIN =================
$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('lErr').textContent = ''; $('lBtn').disabled = true; $('lBtn').textContent = 'Memproses...';
  try {
    await setPersistence(auth, $('lKeep').checked ? browserLocalPersistence : browserSessionPersistence);
    await signInWithEmailAndPassword(auth, $('lEmail').value.trim(), $('lPass').value);
    $('lPass').value = '';
  } catch (err) {
    const c = err.code || '';
    $('lErr').textContent = c.includes('invalid') || c.includes('wrong-password') || c.includes('user-not-found')
      ? 'Email atau password salah.' : c.includes('too-many') ? 'Terlalu banyak percobaan, coba lagi nanti.' : 'Gagal masuk: ' + (err.message || c);
  } finally { $('lBtn').disabled = false; $('lBtn').textContent = 'Masuk'; }
});

onAuthStateChanged(auth, async (user) => {
  unsub.forEach((u) => u()); unsub = [];
  unsubG.forEach((u) => u()); unsubG = [];
  me = null;
  $('vLogin').classList.toggle('hide', !!user);
  $('vApp').classList.toggle('hide', !user);
  if (!user) return;
  try { await initAccount(user); }
  catch (e) {
    console.error(e);
    $('lErr').textContent = e.message || 'Gagal memuat akun.';
    await signOut(auth);
  }
});

// profil akun → workspace (master pertama kali: buat workspace "WA Utama" + pindahkan data lama)
async function initAccount(user) {
  const ref = doc(db, 'bjusers', user.uid);
  let snap = await getDoc(ref);
  if (!snap.exists() && user.email === MASTER_EMAIL) {
    await bootstrapMaster(user);
    snap = await getDoc(ref);
  }
  if (!snap.exists()) throw new Error('Akun ini belum terdaftar di panel. Hubungi master.');
  const p = snap.data();
  if (p.active === false) throw new Error('Akun ini dinonaktifkan oleh master.');
  me = { uid: user.uid, email: user.email, role: p.role || 'agent', ws: p.ws, active: true };
  $('who').textContent = user.email;
  $('whoRole').textContent = ({ master: '👑 Master', admin: '🛠 Admin', agent: '👤 Agent' })[me.role] || me.role;

  if (isMaster()) {
    unsubG.push(onSnapshot(collection(db, 'bjws'), (s) => {
      wsList = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      renderWsPicker(); renderKelola(); renderDashboard(); watchSummaries();
    }, onErr));
  } else {
    // ID biasa hanya boleh membaca workspace miliknya sendiri (aturan keamanan)
    unsubG.push(onSnapshot(doc(db, 'bjws', me.ws), (s) => {
      wsList = s.exists() ? [{ id: me.ws, ...s.data() }] : [{ id: me.ws, name: me.ws, mode: 'open' }];
      renderWsPicker();
    }, onErr));
  }
  if (isMaster()) unsubG.push(onSnapshot(collection(db, 'bjusers'), (s) => {
    users = s.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    renderKelola(); renderDashboard();
  }, onErr));

  document.body.classList.toggle('is-master', isMaster());
  document.body.classList.toggle('no-edit', !canEdit());
  let start = me.ws;
  try { const last = localStorage.getItem('bj_ws'); if (isMaster() && last) start = last; } catch {}
  openWS(start, true);
}

async function bootstrapMaster(user) {
  const WS = 'utama';
  await setDoc(doc(db, 'bjws', WS), { name: 'WA Utama', mode: 'open', createdAt: Date.now() }, { merge: true });
  await setDoc(doc(db, 'bjusers', user.uid), { email: user.email, role: 'master', ws: WS, active: true, createdAt: Date.now() });
  // pindahkan data v4 (jika ada) ke workspace "WA Utama"
  try {
    for (const k of ['control', 'job', 'run', 'status', 'lists']) {
      const s = await getDoc(doc(db, 'bj', k));
      if (s.exists()) await setDoc(doc(db, 'ws', WS, 'd', k), s.data());
    }
    for (const [from, to] of [['bjimg', 'img'], ['bjhist', 'hist']]) {
      const s = await getDocs(collection(db, from));
      for (const d of s.docs) await setDoc(doc(db, 'ws', WS, to, d.id), d.data());
    }
    toast('Data v4 dipindahkan ke workspace "WA Utama" ✅');
  } catch (e) { console.warn('migrasi', e); }
}

// buka workspace (data panel) — master boleh buka semua yang 👁 Terbuka
function openWS(ws, initial) {
  if (!ws) return;
  const info = wsInfo(ws);
  const blocked = isMaster() && !isMemberOf(ws) && info.mode === 'private';
  unsub.forEach((u) => u()); unsub = [];
  job = null; run = null; status = {}; hist = []; lists = { templates: [], blacklist: [], draft: {} };
  draft = { list: '', template: '', name: '', mode: 'text', images: [] };
  $('list').value = ''; $('template').value = ''; $('jobName').value = '';
  fullImg.clear(); viewingHist = null; settingsDirty = false; vault = new Map(); vaultPending.clear();
  if ($('savedTag')) { $('savedTag').textContent = ''; $('savedTag').className = 'saved'; }
  setRefs(ws);
  try { localStorage.setItem('bj_ws', ws); } catch {}
  document.body.classList.toggle('ws-blocked', blocked);
  renderWsPicker();
  if (blocked) { renderAll(); if (!initial) go('dashboard'); return; }
  subscribe();
  renderAll(); renderThumbs(); renderMode();
}

function onErr(e) {
  console.error(e);
  if (String(e.code).includes('permission-denied')) toast('Akses ditolak untuk data ini (cek peran / workspace / aturan Firestore).', true);
}

function subscribe() {
  unsub.push(onSnapshot(R.control, (s) => {
    const d = s.data() || {};
    if (!settingsDirty) S = { ...DEF, ...J(d.settings, {}) }; // perubahan yang belum tersimpan tidak ditimpa
    renderSettings(); renderEstimate(); renderBanner();
  }, onErr));
  unsub.push(onSnapshot(R.job, (s) => { job = J((s.data() || {}).data, null); renderAll(); }, onErr));
  unsub.push(onSnapshot(R.run, (s) => { run = J((s.data() || {}).data, null); renderAll(); syncVault(); }, onErr));
  unsub.push(onSnapshot(R.status, (s) => {
    const d = s.data() || {};
    status = { laptopAt: d.laptopAt || 0, wa: J(d.wa, {}), unread: J(d.unread, []), unreadAt: d.unreadAt || 0 };
    renderPills(); renderChats(); notifyHP(); renderBanner();
  }, onErr));
  unsub.push(onSnapshot(R.lists, (s) => {
    const d = s.data() || {};
    lists = { templates: J(d.templates, []), blacklist: J(d.blacklist, []), draft: J(d.draft, null) };
    if (lists.draft && (!draft.at || (lists.draft.savedBy !== deviceId && lists.draft.at > draft.at))) applyDraft(lists.draft);
    renderTemplates(); renderBlacklist(); renderCheck();
  }, onErr));
  unsub.push(onSnapshot(query(collection(db, 'ws', curWS, 'hist'), orderBy('createdAt', 'desc'), limit(30)), (s) => {
    hist = s.docs.map((d) => J(d.data().data, null)).filter(Boolean);
    renderHist(); renderCheck(); syncVault();
  }, onErr));
  unsub.push(onSnapshot(collection(db, 'ws', curWS, 'vault'), (s) => {
    vault = new Map(s.docs.map((d) => [d.id, d.data()]));
    renderVault(); renderTags(); syncVault();
  }, onErr));
  panelBeat();
}

// ================= HEARTBEAT PANEL =================
const deviceId = (() => { try { let d = localStorage.getItem('bj_dev'); if (!d) { d = uid(); localStorage.setItem('bj_dev', d); } return d; } catch { return uid(); } })();
function panelBeat() {
  if (!auth.currentUser || !R.control || document.body.classList.contains('ws-blocked')) return; // tanda panel terbuka tetap dikirim walau tab sedang tidak dilihat
  setDoc(R.control, { panelAt: Date.now() }, { merge: true }).catch(() => {});
}
setInterval(panelBeat, 30000);
document.addEventListener('visibilitychange', panelBeat);

// ================= NAVIGASI =================
function go(v) {
  if ((v === 'dashboard' || v === 'kelola') && me && !isMaster()) v = 'kontak';
  view = v;
  if (v === 'dashboard') renderDashboard();
  $$('.view').forEach((el) => el.classList.toggle('on', el.dataset.view === v));
  $$('[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  try { localStorage.setItem('bj_view', v); } catch {}
  if (v === 'pesan') renderPreview();
}
$$('[data-v]').forEach((b) => (b.onclick = () => go(b.dataset.v)));

// ================= UTIL KONTAK & PESAN =================
function normPhone(raw) {
  let d = String(raw).replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return d;
}
function parseList(text) {
  const seen = new Set(), out = [], bad = [];
  String(text || '').split(/\r?\n/).forEach((line) => {
    line = line.trim(); if (!line) return;
    const [p, ...rest] = line.split(/[,;\t]/);
    const phone = normPhone(p);
    if (phone.length < 10 || phone.length > 15) { bad.push(line); return; }
    if (seen.has(phone)) return;
    seen.add(phone);
    out.push({ p: phone, n: rest.join(' ').replace(/^"|"$/g, '').trim() });
  });
  return { out, bad };
}
function spin(t) {
  let prev;
  do { prev = t; t = t.replace(/\{([^{}]*\|[^{}]*)\}/g, (_, o) => { const a = o.split('|'); return a[Math.floor(Math.random() * a.length)]; }); } while (t !== prev);
  return t;
}
const render = (tpl, c) => spin(tpl || '').replace(/\{nama\}/gi, c.n || 'bosku').replace(/\{nomor\}/gi, c.p);

function sentBefore(name) {
  const key = String(name || '').trim().toLowerCase();
  const set = new Set();
  if (!key) return set;
  for (const h of hist) if (String(h.name || '').trim().toLowerCase() === key) for (const l of h.log || []) if (l.s === 'ok') set.add(l.p);
  if (job && run && run.jobId === job.id && String(job.name || '').trim().toLowerCase() === key) for (const l of run.log || []) if (l.s === 'ok') set.add(l.p);
  return set;
}
function computeTargets() {
  const { out, bad } = parseList(draft.list);
  const bl = new Set((lists.blacklist || []).map(normPhone));
  const dup = S.dedupe ? sentBefore(draft.name) : new Set();
  let nBl = 0, nDup = 0;
  const items = [];
  for (const c of out) {
    if (bl.has(c.p)) { nBl++; continue; }
    if (dup.has(c.p)) { nDup++; continue; }
    items.push(c);
  }
  return { items, valid: out.length, bad: bad.length, nBl, nDup };
}

// ================= DRAFT (tersinkron antar perangkat) =================
let draftT;
function saveDraft() {
  draft.at = Date.now(); draft.savedBy = deviceId;
  clearTimeout(draftT);
  draftT = setTimeout(() => setDoc(R.lists, { draft: JSON.stringify(draft) }, { merge: true }).catch(onErr), 1200);
}
function applyDraft(d) {
  draft = { list: '', template: '', name: '', mode: 'text', images: [], ...d };
  if (document.activeElement !== $('list')) $('list').value = draft.list;
  renderTagsSoon();
  if (document.activeElement !== $('template')) $('template').value = draft.template;
  if (document.activeElement !== $('jobName')) $('jobName').value = draft.name;
  renderMode(); renderThumbs(); renderCheck(); renderPreview(); renderEstimate();
}

// ================= TAB KONTAK =================
$('list').addEventListener('input', () => { draft.list = $('list').value; saveDraft(); renderCheck(); renderEstimate(); renderTagsSoon(); });
$('fileCsv').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const lines = (await f.text()).split(/\r?\n/).filter((l) => /\d{6,}/.test(l));
  $('list').value = ($('list').value.trim() ? $('list').value.trim() + '\n' : '') + lines.join('\n');
  draft.list = $('list').value; saveDraft(); renderCheck(); renderEstimate();
  toast(`${lines.length} baris ditambahkan dari file.`); e.target.value = '';
});
$('btnClear').onclick = () => { if ($('list').value && confirm('Kosongkan daftar nomor?')) { $('list').value = ''; draft.list = ''; saveDraft(); renderCheck(); renderEstimate(); } };

function renderCheck() {
  const t = computeTargets();
  $('ckValid').textContent = t.valid; $('ckBad').textContent = t.bad; $('ckBl').textContent = t.nBl; $('ckDup').textContent = t.nDup;
  $('ckSend').textContent = t.items.length;
  $('count').textContent = `${t.valid} nomor` + (t.bad ? ` · ${t.bad} salah` : '');
  $('tbKontak').textContent = t.items.length;
  $('ckNote').textContent = S.dedupe ? (draft.name ? `Cek dobel memakai nama blast "${draft.name}".` : 'Isi "Nama blast" di tab Pesan & Foto supaya cek kirim dobel aktif.') : 'Cek kirim dobel sedang dimatikan (tab Pengaturan).';
  if (!run || !run.running) renderBanner();
}
function renderBlacklist() {
  const bl = lists.blacklist || [];
  $('blInfo').textContent = `${bl.length} nomor tidak akan pernah dikirimi.`;
  if (document.activeElement !== $('blList')) $('blList').value = bl.join('\n');
}
$('btnBlSave').onclick = async () => {
  if (!canEdit()) return toast('Hanya Admin/Master yang bisa mengubah blacklist.', true);
  const arr = [...new Set($('blList').value.split(/\r?\n/).map((l) => normPhone(l.split(/[,;\t]/)[0])).filter((p) => p.length >= 10 && p.length <= 15))];
  await setDoc(R.lists, { blacklist: JSON.stringify(arr) }, { merge: true }).catch(onErr);
  toast(`Blacklist disimpan (${arr.length} nomor).`);
};

// ================= TAB PESAN & FOTO =================
$('jobName').addEventListener('input', () => { draft.name = $('jobName').value; saveDraft(); renderCheck(); });
$('template').addEventListener('input', () => { draft.template = $('template').value; saveDraft(); renderPreview(); $('tplLen').textContent = `${draft.template.length} karakter`; });
$$('[data-ins]').forEach((b) => (b.onclick = () => {
  const ta = $('template'), s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? s;
  ta.value = ta.value.slice(0, s) + b.dataset.ins + ta.value.slice(e);
  ta.focus(); ta.selectionStart = ta.selectionEnd = s + b.dataset.ins.length;
  ta.dispatchEvent(new Event('input'));
}));

function renderMode() {
  $$('#mode button').forEach((b) => b.classList.toggle('on', b.dataset.m === draft.mode));
}
$$('#mode button').forEach((b) => (b.onclick = () => { draft.mode = b.dataset.m; saveDraft(); renderMode(); renderPreview(); }));

// --- foto ---
function compress(file, maxSide, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('Gambar tidak bisa dibaca'));
    img.src = URL.createObjectURL(file);
  });
}
async function addImages(files) {
  files = [...files].filter((f) => f.type.startsWith('image/'));
  for (const f of files) {
    if ((draft.images || []).length >= 3) { toast('Maksimal 3 foto.', true); break; }
    try {
      toast('Mengunggah foto...');
      let data = await compress(f, 1280, 0.82);
      if (data.length > 900000) data = await compress(f, 1024, 0.7);
      const thumb = await compress(f, 240, 0.7);
      const id = uid();
      await setDoc(IMG(id), { data, name: f.name, createdAt: Date.now() });
      fullImg.set(id, data);
      draft.images = [...(draft.images || []), { id, name: f.name, thumb }];
      if (draft.mode === 'text') draft.mode = 'both';
      saveDraft(); renderThumbs(); renderMode(); renderPreview();
      toast('Foto ditambahkan ✅');
    } catch (e) { toast('Gagal menambah foto: ' + e.message, true); }
  }
}
$('fileImg').addEventListener('change', (e) => { addImages(e.target.files); e.target.value = ''; });
const drop = $('drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('drag'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('drag'); }));
drop.addEventListener('drop', (e) => addImages(e.dataTransfer.files));

function renderThumbs() {
  const imgs = draft.images || [];
  $('thumbs').innerHTML = imgs.map((im, i) => `<div class="thumb" style="background-image:url('${im.thumb}')"><button class="x" data-rm="${i}">✕</button><span class="tag">${esc(im.name)}</span></div>`).join('');
  $$('[data-rm]').forEach((b) => (b.onclick = async () => {
    const im = imgs[+b.dataset.rm];
    draft.images = imgs.filter((_, k) => k !== +b.dataset.rm);
    if (!draft.images.length && draft.mode !== 'text') draft.mode = 'text';
    saveDraft(); renderThumbs(); renderMode(); renderPreview();
    const inUse = job && run && run.running && (job.images || []).includes(im.id);
    if (!inUse) deleteDoc(IMG(im.id)).catch(() => {});
  }));
  $('addImg').classList.toggle('hide', imgs.length >= 3);
  $('imgInfo').textContent = imgs.length ? `${imgs.length} foto · tiap kontak dapat 1 foto acak · foto sudah dikecilkan otomatis` : 'Belum ada foto. Maks 3 foto, tiap kontak dapat 1 foto acak. Foto otomatis dikecilkan.';
}

async function getFull(id) {
  if (fullImg.has(id)) return fullImg.get(id);
  const s = await getDoc(IMG(id));
  const d = s.exists() ? s.data().data : null;
  if (d) fullImg.set(id, d);
  return d;
}

async function renderPreview() {
  const { out } = parseList(draft.list);
  const c = out.length ? out[pvIndex % out.length] : { p: '6281234567890', n: 'Budi' };
  $('pvAv').textContent = (c.n || '#').charAt(0).toUpperCase();
  $('pvName').textContent = c.n || '+' + c.p; $('pvNum').textContent = c.p;
  $('pvInfo').textContent = out.length ? `Contoh untuk kontak ${(pvIndex % out.length) + 1} dari ${out.length}` : 'Contoh (daftar nomor masih kosong)';
  const useImg = draft.mode !== 'text' && (draft.images || []).length;
  const useTxt = draft.mode !== 'image';
  const txt = useTxt ? render(draft.template, c) : '';
  const im = useImg ? draft.images[Math.floor(Math.random() * draft.images.length)] : null;
  const time = new Date().toTimeString().slice(0, 5).replace(':', '.');
  if (!txt && !im) { $('pvBub').className = 'bub empty'; $('pvBub').textContent = 'Tulis pesan atau tambah foto untuk melihat preview.'; return; }
  $('pvBub').className = 'bub';
  $('pvBub').innerHTML = (im ? `<img src="${im.thumb}" alt="">` : '') + (txt ? `<p>${esc(txt)}</p>` : '') + `<div class="tm">${time} ✓✓</div>`;
  if (im) { const full = await getFull(im.id).catch(() => null); const el = $('pvBub').querySelector('img'); if (full && el) el.src = full; }
}
$('btnShuffle').onclick = () => { pvIndex++; renderPreview(); };

// --- template tersimpan ---
function renderTemplates() {
  const sel = $('tplSel'), cur = sel.value;
  sel.innerHTML = '<option value="">— pilih template —</option>' + (lists.templates || []).map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('');
  if (cur && lists.templates[cur]) sel.value = cur;
}
$('tplSel').onchange = () => {
  const t = lists.templates[$('tplSel').value]; if (!t) return;
  $('template').value = t.text; draft.template = t.text; if (t.mode) draft.mode = t.mode;
  if (t.name && !draft.name) { draft.name = t.name; $('jobName').value = t.name; }
  saveDraft(); renderMode(); renderPreview(); renderCheck();
};
$('tplSave').onclick = async () => {
  if (!canEdit()) return toast('Hanya Admin/Master yang bisa menyimpan template.', true);
  if (!draft.template.trim()) return toast('Pesan masih kosong.', true);
  const cur = lists.templates[$('tplSel').value];
  const name = prompt('Nama template:', cur ? cur.name : draft.name || 'Template baru'); if (!name) return;
  const arr = [...(lists.templates || [])];
  const i = arr.findIndex((t) => t.name === name);
  const t = { name, text: draft.template, mode: draft.mode };
  if (i >= 0) arr[i] = t; else arr.push(t);
  await setDoc(R.lists, { templates: JSON.stringify(arr) }, { merge: true }).catch(onErr);
  toast('Template disimpan 💾');
};
$('tplDel').onclick = async () => {
  if (!canEdit()) return toast('Hanya Admin/Master yang bisa menghapus template.', true);
  const i = $('tplSel').value; if (i === '') return toast('Pilih template dulu.', true);
  if (!confirm(`Hapus template "${lists.templates[i].name}"?`)) return;
  const arr = lists.templates.filter((_, k) => k !== +i);
  await setDoc(R.lists, { templates: JSON.stringify(arr) }, { merge: true }).catch(onErr);
};

// ================= TAB PENGATURAN =================
let setT, settingsDirty = false;
function showSaved(ok) {
  const el = $('savedTag'); if (!el) return;
  el.textContent = ok ? '✓ Tersimpan' : '⚠ Gagal menyimpan';
  el.className = 'saved ' + (ok ? 'ok' : 'bad');
}
function saveSettings() {
  if (!canEdit()) return;
  settingsDirty = true;
  const el = $('savedTag'); if (el) { el.textContent = 'Menyimpan...'; el.className = 'saved wait'; }
  clearTimeout(setT);
  setT = setTimeout(async () => {
    try { await setDoc(R.control, { settings: JSON.stringify(S) }, { merge: true }); showSaved(true); }
    catch (e) { onErr(e); showSaved(false); }
    finally { settingsDirty = false; }
  }, 600);
}
function renderSettings() {
  $$('[data-s]').forEach((el) => {
    if (document.activeElement === el) return;
    const v = S[el.dataset.s];
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? '';
  });
  const p = Object.entries(PRESETS).find(([, v]) => Object.entries(v).every(([k, x]) => Number(S[k]) === x));
  $$('.pre').forEach((b) => b.classList.toggle('on', !!p && b.dataset.p === p[0]));
  $('notifHPInfo').textContent = 'Notification' in window
    ? (Notification.permission === 'granted' ? 'Diizinkan di perangkat ini (saat website panel terbuka)' : 'Belum diizinkan — tekan tombol di bawah')
    : 'Browser ini tidak mendukung notifikasi';
}
$$('[data-s]').forEach((el) => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
  const k = el.dataset.s;
  S[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value;
  saveSettings(); renderEstimate(); renderCheck();
  if (el.type === 'checkbox') renderSettings();
}));
$$('.pre').forEach((b) => (b.onclick = () => { if (!canEdit()) return; Object.assign(S, PRESETS[b.dataset.p]); saveSettings(); renderSettings(); renderEstimate(); toast(`Preset ${b.querySelector('h3').textContent} dipakai.`); }));

function renderEstimate() {
  const n = computeTargets().items.length;
  if (!n) { $('estimate').innerHTML = 'Isi daftar nomor untuk melihat perkiraan waktu.'; return; }
  const k = Math.min(n, Number(S.daily) || n);
  const avg = (Number(S.dmin) + Number(S.dmax)) / 2 + (S.typing ? 5 : 0) + 4;
  const restEvery = (Number(S.restEveryMin) + Number(S.restEveryMax)) / 2;
  const rests = restEvery > 0 ? Math.floor((k - 1) / restEvery) : 0;
  let mins = (k * avg) / 60 + rests * ((Number(S.restMinMin) + Number(S.restMinMax)) / 2);
  if (Number(S.perHour) > 0) mins = Math.max(mins, (k / Number(S.perHour)) * 60);
  mins = Math.round(mins);
  const end = new Date(Date.now() + mins * 60000);
  const hhmm = (d) => String(d.getHours()).padStart(2, '0') + '.' + String(d.getMinutes()).padStart(2, '0');
  let txt = `⏱ ${k} pesan butuh ±<b>${Math.floor(mins / 60)} jam ${mins % 60} menit</b>` + (rests ? ` (termasuk ±${rests}× istirahat)` : '') + `. Kalau mulai sekarang, selesai ±<b>${hhmm(end)}</b>.`;
  if (S.workOn) {
    const [eh, em] = String(S.workEnd).split(':').map(Number);
    const we = new Date(); we.setHours(eh, em, 0, 0);
    if (end > we && Date.now() < we) txt += ` Jam kerja habis ${S.workEnd} → sisanya lanjut otomatis besok ${S.workStart}.`;
  }
  if (n > k) txt += ` Sisa ${n - k} nomor dilanjut besok (batas harian).`;
  $('estimate').innerHTML = txt;
}

// ================= PERINTAH KE LAPTOP =================
async function sendCmd(type, extra = {}) {
  await setDoc(R.control, { cmd: JSON.stringify({ id: uid(), type, at: Date.now(), ...extra }), panelAt: Date.now() }, { merge: true });
}
const laptopOnline = () => Date.now() - (status.laptopAt || 0) < 90000;

async function archiveCurrent() {
  if (!job || !run || run.jobId !== job.id || !(run.log || []).length) return;
  const ok = run.log.filter((l) => l.s === 'ok').length;
  const sum = {
    id: job.id, name: job.name, createdAt: job.createdAt, total: job.items.length, done: run.index, ok,
    fail: run.log.length - ok, replied: (run.replied || []).length, status: run.stopReason || (run.running ? 'berjalan' : 'berhenti'), log: run.log,
  };
  await setDoc(HISTDOC(job.id), { data: JSON.stringify(sum), createdAt: job.createdAt || Date.now() });
}

async function startJob(items, name, opts = {}) {
  if (run && run.running) return toast('Blast masih berjalan. Tekan Stop dulu.', true);
  if (!items.length) return toast('Tidak ada nomor yang akan dikirim.', true);
  const imgs = draft.images || [];
  const mode = opts.mode || draft.mode;
  if ((mode === 'image' || mode === 'both') && !imgs.length && !opts.keepItems) return toast('Mode foto dipilih tapi belum ada foto.', true);
  if (mode !== 'image' && !draft.template.trim() && !opts.keepItems) return toast('Pesan masih kosong.', true);
  let msg = `Kirim ke ${items.length} nomor?\nNama blast: ${name || '(tanpa nama)'}`;
  if (!laptopOnline()) msg += '\n\n⚠️ Laptop kerja sedang OFFLINE. Blast akan mulai begitu laptop online.';
  if (!confirm(msg)) return;
  try {
    await archiveCurrent();
    const id = uid();
    const finalItems = opts.keepItems ? items : items.map((c) => ({
      p: c.p, n: c.n,
      t: mode === 'image' ? '' : render(draft.template, c),
      img: mode === 'text' ? '' : imgs[Math.floor(Math.random() * imgs.length)].id,
    }));
    const newJob = { id, name: name || 'Blast ' + today(), mode, createdAt: Date.now(), images: [...new Set(finalItems.map((x) => x.img).filter(Boolean))], items: finalItems };
    await setDoc(R.job, { data: JSON.stringify(newJob), updatedAt: Date.now() });
    await sendCmd('start', { jobId: id });
    toast('Blast dikirim ke laptop 🚀');
    go('laporan');
  } catch (e) { onErr(e); toast('Gagal memulai: ' + e.message, true); }
}

$('btnStart').onclick = () => {
  const t = computeTargets();
  if (!draft.name.trim()) { go('pesan'); $('jobName').focus(); return toast('Isi "Nama blast" dulu (misal: Event Natal 2026).', true); }
  startJob(t.items, draft.name.trim());
};
$('btnStop').onclick = async () => { await sendCmd('stop').catch(onErr); toast('Perintah Stop dikirim.'); };
$('btnResume').onclick = async () => {
  if (run && run.stopReason === 'daily' && run.daily && run.daily.date === today() && run.daily.count >= S.daily)
    if (!confirm('Batas harian hari ini sudah tercapai. Tetap lanjutkan? (naikkan dulu batas per hari di Pengaturan)')) return;
  await sendCmd('resume').catch(onErr); toast('Perintah Lanjutkan dikirim.');
};

// ================= HEADER, BANNER =================
function renderPills() {
  const lo = laptopOnline();
  const p = $('pLaptop'); p.className = 'pill ' + (lo ? 'on' : 'off');
  p.querySelector('span').textContent = lo ? 'Laptop kerja online' : status.laptopAt ? 'Laptop offline' : 'Laptop belum terhubung';
  const w = $('pWA'), wa = status.wa || {};
  const waOk = lo && wa.auth;
  w.className = 'pill ' + (waOk ? 'on' : 'off');
  w.querySelector('span').textContent = waOk ? 'WhatsApp Web terhubung' : lo ? (wa.ready ? 'WhatsApp logout' : 'WhatsApp memuat...') : 'WhatsApp tidak diketahui';
}

function renderBanner() {
  const t = $('bTitle');
  const lo = laptopOnline();
  const total = job && run && run.jobId === job.id ? job.items.length : 0;
  const idx = total ? run.index : 0;
  const running = !!(run && run.running && total);
  let icon = '⏸️', title = 'SIAP', cls = '', sub = '';

  if (!total) {
    const n = computeTargets().items.length;
    title = n ? `SIAP KIRIM · ${n} nomor` : 'SIAP';
    sub = n ? `Mode: ${({ text: 'Teks saja', image: 'Foto saja', both: 'Foto + Caption' })[draft.mode]} · klik Mulai Blast` : 'Isi daftar nomor & pesan, lalu klik Mulai Blast.';
  } else if (running) {
    const left = (run.nextAt || 0) - Date.now();
    if (!lo) { icon = '⚠️'; title = 'LAPTOP OFFLINE'; cls = 'bad'; sub = 'Blast tertahan. Cek laptop: sleep? Chrome tertutup? internet putus?'; }
    else if (run.phase === 'sending') { icon = '📤'; title = `MENGIRIM · ${idx + 1}/${total}`; cls = 'run'; }
    else if (run.wait === 'panel' || run.wait === 'hours' || run.wait === 'hour') { icon = '⏳'; title = run.wait === 'hours' ? 'DI LUAR JAM KERJA' : run.wait === 'hour' ? `BATAS PER JAM · lanjut ${mmss(left)}` : 'MENUNGGU PANEL'; cls = 'wait'; }
    else if (left > 0) { icon = '⏳'; title = `BERJALAN · berikutnya ${mmss(left)}`; cls = 'run'; }
    else { icon = '📤'; title = 'BERJALAN'; cls = 'run'; }
    if (!sub) sub = `${job.name} · ${run.note || ''}`;
  } else {
    sub = `${job.name} · ${run.note || ''}`;
    if (run.stopReason === 'done' || idx >= total) { icon = '✅'; title = 'SELESAI'; cls = 'done'; }
    else if (run.stopReason === 'logout') { icon = '⚠️'; title = 'WHATSAPP LOGOUT'; cls = 'bad'; }
    else if (run.stopReason === 'daily') { icon = '🛑'; title = 'BATAS HARIAN TERCAPAI'; cls = 'wait'; }
    else { icon = '⏸️'; title = `BERHENTI · ${idx}/${total}`; }
  }
  $('bIcon').textContent = icon; t.textContent = title; t.className = 'b-title ' + cls; $('bSub').textContent = sub;
  $('bBar').style.width = (total ? (idx / total) * 100 : 0) + '%';
  $('btnStart').disabled = running;
  $('btnStop').disabled = !running;
  $('btnResume').disabled = running || !total || idx >= total;

  const w = $('warn'); let warn = '';
  if (run && run.stopReason === 'logout' && !running) warn = `⚠️ <b>WhatsApp Web logout terdeteksi</b> — blast dihentikan otomatis di ${idx}/${total}. Login ulang WA di laptop, lalu klik ↻ Lanjutkan.`;
  else if (!status.laptopAt) warn = '⚠️ Ekstensi di laptop belum pernah terhubung. Pasang ekstensi BlastWA_Jord, login di ikon ekstensi, lalu buka WhatsApp Web.';
  else if (running && !lo) warn = '⚠️ Laptop kerja offline. Blast otomatis lanjut begitu laptop online lagi.';
  w.innerHTML = warn; w.classList.toggle('hide', !warn);
}

// ================= LAPORAN =================
const LABEL = { ok: 'Terkirim', invalid: 'Tidak terdaftar WA', timeout: 'Timeout', gagal: 'Gagal kirim', logout: 'WA logout' };
const CLS = { ok: 'st-ok', invalid: 'st-bad', timeout: 'st-warn', gagal: 'st-warn', logout: 'st-bad' };

function curLog() {
  if (viewingHist) return { name: viewingHist.name, log: viewingHist.log || [], queue: [], total: viewingHist.total };
  if (job && run && run.jobId === job.id) return { name: job.name, log: run.log || [], queue: job.items.slice(run.index), total: job.items.length, items: job.items };
  return { name: '', log: [], queue: [], total: 0 };
}
const imgName = (id) => { if (!id) return '—'; const i = (job && job.images ? job.images.indexOf(id) : -1); return i >= 0 ? 'foto-' + (i + 1) : 'foto'; };

function renderReport() {
  const c = curLog();
  const ok = c.log.filter((l) => l.s === 'ok').length;
  $('sDone').textContent = `${viewingHist ? viewingHist.done ?? c.log.length : (run && job && run.jobId === job.id ? run.index : 0)}/${c.total}`;
  $('sOk').textContent = ok; $('sFail').textContent = c.log.length - ok;
  const hr = run && run.hour && run.hour.key === hourKey() ? run.hour.count : 0;
  const dy = run && run.daily && run.daily.date === today() ? run.daily.count : 0;
  $('sDay').textContent = `${hr} · ${dy}`;
  $('histBanner').classList.toggle('hide', !viewingHist);
  if (viewingHist) $('histBanner').innerHTML = `<span>📂 Melihat riwayat: <b>${esc(viewingHist.name)}</b></span><button id="btnBackCur">← Kembali ke blast terbaru</button>`;
  const back = $('btnBackCur'); if (back) back.onclick = () => { viewingHist = null; renderReport(); };

  const match = (x) => !q || x.p.includes(q) || String(x.n || '').toLowerCase().includes(q.toLowerCase());
  if (filter === 'queue') {
    $('thead').innerHTML = '<tr><th>#</th><th>Nomor</th><th>Nama</th><th>Pesan</th></tr>';
    const start = c.total - c.queue.length;
    const rows = c.queue.map((x, k) => ({ ...x, i: start + k })).filter(match);
    $('tbody').innerHTML = rows.length ? rows.slice(0, 500).map((x) => `<tr><td>${x.i + 1}</td><td>${esc(x.p)}</td><td>${esc(x.n)}</td><td class="msg" title="${esc(x.t)}">${x.img ? '🖼️ ' : ''}${esc(x.t)}</td></tr>`).join('')
      : '<tr><td colspan="4" class="empty">Antrean kosong.</td></tr>';
    return;
  }
  $('thead').innerHTML = '<tr><th>#</th><th>Nomor</th><th>Nama</th><th>Foto</th><th>Kontak</th><th>Status</th><th>Waktu</th></tr>';
  const rows = c.log.map((l, i) => ({ ...l, i })).filter((l) => (filter === 'all' || (filter === 'ok' ? l.s === 'ok' : l.s !== 'ok')) && match(l)).reverse();
  $('tbody').innerHTML = rows.length ? rows.slice(0, 1000).map((l) => `<tr><td>${l.i + 1}</td><td>${esc(l.p)}</td><td>${esc(l.n)}</td><td>${l.img ? imgName(l.img) : '—'}</td><td>${l.c === 'ok' ? '<span class="st-ok">✓ disimpan</span>' : l.c === 'gagal' ? '<span class="st-warn">✗ gagal</span>' : '—'}</td><td class="${CLS[l.s] || ''}" title="${esc(l.m || '')}">${esc(LABEL[l.s] || l.s)}</td><td>${esc((l.t || '').slice(11, 19))}</td></tr>`).join('')
    : '<tr><td colspan="7" class="empty">Belum ada laporan.</td></tr>';
}
$('search').addEventListener('input', (e) => { q = e.target.value.trim(); renderReport(); });
$$('.chip[data-f]').forEach((b) => (b.onclick = () => { $$('.chip[data-f]').forEach((x) => x.classList.toggle('active', x === b)); filter = b.dataset.f; renderReport(); }));

$('btnRetry').onclick = () => {
  if (viewingHist) return toast('Kembali ke blast terbaru dulu.', true);
  if (!job || !run || run.jobId !== job.id) return toast('Belum ada blast.', true);
  const failed = new Set(run.log.filter((l) => l.s === 'gagal' || l.s === 'timeout' || l.s === 'logout').map((l) => l.p));
  const items = job.items.filter((x) => failed.has(x.p));
  if (!items.length) return toast('Tidak ada yang gagal untuk dikirim ulang (nomor "tidak terdaftar WA" tidak diulang).', true);
  startJob(items, job.name + ' (ulang)', { keepItems: true, mode: job.mode });
};
$('btnCopyFail').onclick = async () => {
  const nums = curLog().log.filter((l) => l.s !== 'ok').map((l) => (l.n ? `${l.p},${l.n}` : l.p));
  if (!nums.length) return toast('Tidak ada nomor gagal.', true);
  try { await navigator.clipboard.writeText(nums.join('\n')); toast(`${nums.length} nomor disalin.`); } catch { toast('Gagal menyalin.', true); }
};
$('btnExport').onclick = () => {
  const c = curLog(); if (!c.log.length) return toast('Belum ada laporan.', true);
  const qq = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['nomor', 'nama', 'status', 'kontak disimpan', 'waktu', 'keterangan'], ...c.log.map((l) => [l.p, l.n, LABEL[l.s] || l.s, l.c === 'ok' ? 'ya' : l.c === 'gagal' ? 'gagal' : '', l.t, l.m || ''])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(qq).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = `laporan-${(c.name || 'blast').replace(/[^\w-]+/g, '_')}-${today()}.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

function renderHist() {
  const items = [];
  if (job && run && run.jobId === job.id) {
    const ok = (run.log || []).filter((l) => l.s === 'ok').length;
    items.push({ cur: true, name: job.name, createdAt: job.createdAt, txt: `${run.index}/${job.items.length} · ${ok} terkirim · ${run.running ? 'berjalan' : run.stopReason === 'done' ? 'selesai' : 'berhenti'}` });
  }
  for (const h of hist) if (!job || h.id !== job.id) items.push({ h, name: h.name, createdAt: h.createdAt, txt: `${h.done ?? h.log.length}/${h.total} · ${h.ok} terkirim · ${h.replied || 0} membalas · ${h.status === 'done' ? 'selesai' : h.status}` });
  const fmt = (t) => new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  $('histList').innerHTML = items.length ? items.map((x, i) => `<div class="hist ${x.cur ? 'cur' : ''}"><div><b>${x.cur ? '▶ ' : ''}${esc(x.name)}</b><small>${fmt(x.createdAt)} · ${esc(x.txt)}</small></div><button data-h="${i}">${x.cur ? 'Lihat' : 'Buka'}</button></div>`).join('')
    : '<p class="mute">Belum ada riwayat.</p>';
  $$('[data-h]').forEach((b) => (b.onclick = () => { const x = items[+b.dataset.h]; viewingHist = x.cur ? null : x.h; filter = 'all'; $$('.chip[data-f]').forEach((c) => c.classList.toggle('active', c.dataset.f === 'all')); renderReport(); if (isMobile()) window.scrollTo({ top: 0, behavior: 'smooth' }); }));
}

// ================= BALASAN MASUK =================
const COLORS = [['#14532d', '#4ade80'], ['#1e3a8a', '#93c5fd'], ['#4a2e12', '#fbbf24'], ['#4c1d95', '#c4b5fd'], ['#7f1d1d', '#fca5a5']];
function renderChats() {
  const list = (status.unread || []).slice().sort((a, b) => a.t - b.t);
  const n = list.length;
  $('tbBalasan').textContent = n || ''; $('bnBadge').textContent = n || '';
  document.title = (n ? `(${n}) ` : '') + '#BlastWA_Jord';
  const sentSet = new Set(run && run.log ? run.log.filter((l) => l.s === 'ok').map((l) => l.p) : []);
  const remind = Number(S.remindMin) || 10;
  $('chatList').innerHTML = n ? list.map((c, i) => {
    const mins = Math.max(0, Math.round((Date.now() / 1000 - c.t) / 60));
    const who = c.name || (c.phone ? '+' + c.phone : 'Tanpa nama');
    const col = COLORS[(c.phone || c.id).length % COLORS.length];
    const fromBlast = c.blast || (c.phone && sentSet.has(c.phone));
    const hot = mins >= remind;
    const waLink = c.phone ? `<a href="https://wa.me/${c.phone}" target="_blank" rel="noopener">📱 Balas di HP</a>` : '';
    return `<div class="it ${hot ? 'hot' : ''}"><div class="av2" style="background:${col[0]};color:${col[1]}">${esc(who.replace(/^\+/, '').charAt(0).toUpperCase())}</div>
      <div class="mid"><b>${esc(who)}</b>${fromBlast ? `<span class="tagb">dari blast ${esc(job ? job.name : '')}</span>` : ''}<div>${esc(c.body)}</div></div>
      <div class="rt"><span class="wait ${hot ? 'hot' : ''}">${hot ? '⏰ ' : ''}${mins < 1 ? 'baru' : mins + ' menit'}</span><span class="cnt">${c.count}</span>
      ${isMobile() ? waLink : `<button data-open="${i}">💬 Buka di laptop</button>`}</div></div>`;
  }).join('') : '<div class="emptybox">🎉 Semua chat sudah dibalas.</div>';
  $$('[data-open]').forEach((b) => (b.onclick = async () => {
    const c = list[+b.dataset.open];
    await sendCmd('openChat', { chatId: c.id, phone: c.phone }).catch(onErr);
    toast('Chat dibuka di WhatsApp Web laptop.');
  }));
  $('unreadAt').textContent = status.unreadAt ? `Terakhir dicek ${new Date(status.unreadAt).toLocaleTimeString('id-ID')}.` : '';

  const sent = run && run.log ? run.log.filter((l) => l.s === 'ok').length : 0;
  const rep = run && run.replied ? run.replied.length : 0;
  $('rReplied').textContent = rep; $('rSent').textContent = sent;
  $('rInfo').textContent = sent ? `${Math.round((rep / sent) * 100)}% penerima ${job ? job.name : 'blast'} membalas.` : 'Belum ada pesan blast terkirim.';
}

// notifikasi di perangkat ini (HP / laptop lain) saat website terbuka
const seenChat = new Map();
let firstLoad = true;
function notifyHP() {
  const list = status.unread || [];
  if (!firstLoad && S.notifHP && 'Notification' in window && Notification.permission === 'granted') {
    for (const c of list) {
      if (seenChat.get(c.id) === c.t) continue;
      try { new Notification(`💬 ${c.name || '+' + c.phone}`, { body: c.body, tag: c.id, icon: 'icon.png' }); } catch {}
    }
  }
  seenChat.clear(); for (const c of list) seenChat.set(c.id, c.t);
  firstLoad = false;
}
$('btnNotifPerm').onclick = async () => {
  if (!('Notification' in window)) return toast('Browser ini tidak mendukung notifikasi.', true);
  const p = await Notification.requestPermission();
  renderSettings();
  toast(p === 'granted' ? 'Notifikasi diizinkan ✅' : 'Notifikasi ditolak. Ubah di pengaturan browser.', p !== 'granted');
};

// ================= RENDER SEMUA + JAM =================
function renderAll() { renderBanner(); renderReport(); renderHist(); renderChats(); renderCheck(); }
setInterval(() => {
  const n = new Date(), p = (x) => String(x).padStart(2, '0');
  $('clock').textContent = `${p(n.getHours())}.${p(n.getMinutes())}.${p(n.getSeconds())}`;
  if (auth.currentUser) { renderBanner(); renderPills(); }
}, 1000);
setInterval(() => { if (auth.currentUser) renderChats(); }, 30000);
window.addEventListener('resize', () => renderChats());

// buka tab terakhir yang dipakai (dipanggil paling akhir supaya semua fungsi sudah siap)
go((() => { try { return localStorage.getItem('bj_view') || 'kontak'; } catch { return 'kontak'; } })());

// =====================================================================
// ======================  FITUR v5  ===================================
// =====================================================================

// ---------- pemilih workspace + label mode ----------
function renderWsPicker() {
  const sel = $('wsSel'); if (!sel || !me) return;
  sel.innerHTML = wsList.map((w) => `<option value="${esc(w.id)}">🗂 ${esc(w.name)}${w.mode === 'private' ? ' 🔒' : ''}${w.id === me.ws ? ' (saya)' : ''}</option>`).join('');
  if (curWS) sel.value = curWS;
  sel.disabled = !isMaster() || wsList.length < 2;
  const info = wsInfo(curWS);
  const lab = $('wsMode');
  lab.className = 'pill ' + (info.mode === 'private' ? 'off' : 'on');
  lab.querySelector('span').textContent = info.mode === 'private' ? '🔒 Privat · tidak terlihat master' : '👁 Data workspace ini bisa dilihat master';
}
$('wsSel').addEventListener('change', (e) => openWS(e.target.value));

// ---------- ringkasan per workspace (untuk dashboard) ----------
const sumUnsub = {};
function watchSummaries() {
  if (!isMaster()) return;
  for (const w of wsList) {
    if (sumUnsub[w.id]) continue;
    sumUnsub[w.id] = onSnapshot(doc(db, 'ws', w.id, 'pub', 'summary'), (s) => { summaries[w.id] = s.data() || {}; renderDashboard(); }, () => {});
    unsubG.push(() => { sumUnsub[w.id](); delete sumUnsub[w.id]; });
  }
}

function renderDashboard() {
  const box = $('dashGrid'); if (!box || !isMaster()) return;
  if (!wsList.length) { box.innerHTML = '<p class="mute">Belum ada workspace.</p>'; return; }
  box.innerHTML = wsList.map((w) => {
    const s = summaries[w.id] || {};
    const online = Date.now() - (s.laptopAt || 0) < 90000;
    const members = users.filter((u) => u.ws === w.id).map((u) => u.email.split('@')[0]).join(', ') || '—';
    const priv = w.mode === 'private' && !isMemberOf(w.id);
    const pct = s.total ? Math.round(((s.index || 0) / s.total) * 100) : 0;
    const state = s.running ? (online ? `<span class="green">⏳ BERJALAN · ${s.index || 0}/${s.total || 0}</span>` : '<span class="red">⚠️ LAPTOP OFFLINE</span>')
      : s.total ? `<span class="mute">⏸ ${s.stopReason === 'done' ? 'SELESAI' : 'BERHENTI'} · ${s.index || 0}/${s.total}</span>` : '<span class="mute">Belum ada blast</span>';
    const offFor = s.laptopAt ? Math.round((Date.now() - s.laptopAt) / 60000) : null;
    return `<div class="wcard">
      <div class="wtop"><b>🗂 ${esc(w.name)}</b><span class="md ${w.mode === 'private' ? 'm-p' : 'm-o'}">${w.mode === 'private' ? '🔒 Privat' : '👁 Terbuka'}</span></div>
      <div class="mute small">💻 <span class="dot ${online ? 'on' : 'off'}"></span> ${online ? 'Laptop online' : offFor !== null ? `Laptop offline ${offFor} mnt` : 'Laptop belum terhubung'}${online ? (s.waAuth ? ' · 💬 WA terhubung' : ' · 💬 WA belum siap') : ''}</div>
      <div class="wstate">${state}</div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="kv"><span>Terkirim hari ini</span><b class="green">${s.dailyCount || 0}</b></div>
      <div class="kv"><span>Belum dibalas</span><b class="${s.unreadCount ? 'red' : ''}">${priv ? '🔒' : s.unreadCount || 0}</b></div>
      ${priv ? '<div class="kv"><span>Isi kontak &amp; laporan</span><b class="mute">🔒 privat</b></div>' : `<div class="kv"><span>Blast</span><b>${esc(s.jobName || '—')}</b></div>`}
      <div class="kv"><span>Anggota</span><b>${esc(members)}</b></div>
      <button class="wide mini" data-openws="${esc(w.id)}" ${priv ? 'disabled' : ''}>${priv ? '🔒 Hanya status' : 'Buka workspace →'}</button>
    </div>`;
  }).join('');
  $$('[data-openws]').forEach((b) => (b.onclick = () => { openWS(b.dataset.openws); go('laporan'); }));
}
setInterval(() => { if (isMaster() && view === 'dashboard') renderDashboard(); }, 15000);

// ---------- kelola akun & workspace (master) ----------
const ROLE = { master: ['MASTER', 'r-m'], admin: ['ADMIN', 'r-a'], agent: ['AGENT', 'r-g'] };
function renderKelola() {
  if (!isMaster() || !$('wsBox')) return;
  $('wsBox').innerHTML = wsList.map((w) => `
    <div class="wcard">
      <div class="wtop"><b>${esc(w.name)}</b>
        <span><span class="md ${w.mode === 'private' ? 'm-p' : 'm-o'}">${w.mode === 'private' ? '🔒 Privat' : '👁 Terbuka'}</span>
        <button class="mini" data-wsedit="${esc(w.id)}">✎</button></span></div>
      ${users.filter((u) => u.ws === w.id).map((u) => `<div class="urow ${u.active === false ? 'dim' : ''}"><span class="role ${ROLE[u.role][1]}">${ROLE[u.role][0]}</span><span class="em">${esc(u.email)}</span><span class="mute small">${u.active === false ? '⛔ nonaktif' : ''}</span></div>`).join('') || '<div class="mute small">Belum ada anggota.</div>'}
    </div>`).join('');
  $('userBody').innerHTML = users.map((u) => `<tr class="${u.active === false ? 'dim' : ''}">
      <td>${esc(u.email)}</td>
      <td><span class="role ${ROLE[u.role][1]}">${ROLE[u.role][0]}</span></td>
      <td>${esc(wsInfo(u.ws).name)}</td>
      <td class="${u.active === false ? 'red' : 'green'}">${u.active === false ? 'nonaktif' : 'aktif'}</td>
      <td>${u.uid === me.uid ? '<span class="mute small">anda</span>' : `<button class="mini" data-uedit="${esc(u.uid)}">⋯ Atur</button>`}</td></tr>`).join('');
  $$('[data-wsedit]').forEach((b) => (b.onclick = () => openWsModal(b.dataset.wsedit)));
  $$('[data-uedit]').forEach((b) => (b.onclick = () => openUserModal(b.dataset.uedit)));
  const opts = wsList.map((w) => `<option value="${esc(w.id)}">🗂 ${esc(w.name)} (${w.mode === 'private' ? '🔒 Privat' : '👁 Terbuka'})</option>`).join('');
  $('nuWs').innerHTML = opts; $('euWs').innerHTML = opts;
}

function modal(id, show) { $(id).classList.toggle('hide', !show); }
$$('[data-close]').forEach((b) => (b.onclick = () => modal(b.dataset.close, false)));

// --- workspace baru / ubah ---
let editingWs = null;
$('btnNewWs').onclick = () => openWsModal(null);
function openWsModal(id) {
  editingWs = id;
  const w = id ? wsInfo(id) : { name: '', mode: 'open' };
  $('wsTitle').textContent = id ? '✎ Ubah workspace' : '＋ Workspace baru';
  $('wsName').value = w.name || '';
  $$('[name=wsmode]').forEach((r) => (r.checked = r.value === (w.mode || 'open')));
  $('wsErr').textContent = '';
  modal('mWs', true);
}
$('wsSave').onclick = async () => {
  const name = $('wsName').value.trim();
  const mode = ($$('[name=wsmode]').find((r) => r.checked) || {}).value || 'open';
  if (!name) { $('wsErr').textContent = 'Isi nama workspace.'; return; }
  const id = editingWs || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) + '-' + Math.random().toString(36).slice(2, 6);
  try {
    await setDoc(doc(db, 'bjws', id), editingWs ? { name, mode } : { name, mode, createdAt: Date.now() }, { merge: true });
    modal('mWs', false); toast(editingWs ? 'Workspace diubah ✅' : 'Workspace dibuat ✅');
  } catch (e) { $('wsErr').textContent = 'Gagal: ' + (e.message || e.code); }
};

// --- buat ID baru (pakai instance Firebase kedua supaya master tidak ikut keluar) ---
$('btnNewUser').onclick = () => {
  if (!wsList.length) return toast('Buat workspace dulu.', true);
  $('nuEmail').value = ''; $('nuPass').value = ''; $('nuErr').textContent = '';
  $$('[name=nurole]').forEach((r) => (r.checked = r.value === 'agent'));
  modal('mUser', true);
};
let creator = null;
$('nuSave').onclick = async () => {
  const email = $('nuEmail').value.trim().toLowerCase(), pass = $('nuPass').value;
  const role = ($$('[name=nurole]').find((r) => r.checked) || {}).value || 'agent';
  const ws = $('nuWs').value;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('nuErr').textContent = 'Email tidak valid.'; return; }
  if (pass.length < 8) { $('nuErr').textContent = 'Password minimal 8 karakter.'; return; }
  $('nuSave').disabled = true; $('nuSave').textContent = 'Membuat...';
  try {
    if (!creator) creator = getAuth(initializeApp(firebaseConfig, 'creator'));
    await setPersistence(creator, inMemoryPersistence);
    const cred = await createUserWithEmailAndPassword(creator, email, pass);
    await setDoc(doc(db, 'bjusers', cred.user.uid), { email, role, ws, active: true, createdAt: Date.now(), createdBy: me.email });
    await signOut(creator);
    modal('mUser', false); toast(`ID ${email} dibuat ✅`);
  } catch (e) {
    const c = e.code || '';
    $('nuErr').textContent = c.includes('email-already-in-use') ? 'Email ini sudah terdaftar.' : c.includes('operation-not-allowed') || c.includes('admin-restricted')
      ? 'Pendaftaran akun di Firebase masih dimatikan (Authentication → Settings → User actions → Enable create).' : 'Gagal: ' + (e.message || c);
  } finally { $('nuSave').disabled = false; $('nuSave').textContent = 'Buat ID'; }
};

// --- atur ID (peran, workspace, aktif, reset password) ---
let editingUser = null;
function openUserModal(id) {
  const u = users.find((x) => x.uid === id); if (!u) return;
  editingUser = u;
  $('euEmail').textContent = u.email;
  $$('[name=eurole]').forEach((r) => (r.checked = r.value === u.role));
  $('euWs').value = u.ws;
  $('euToggle').textContent = u.active === false ? '✅ Aktifkan lagi' : '⛔ Nonaktifkan';
  $('euErr').textContent = '';
  modal('mEditUser', true);
}
$('euSave').onclick = async () => {
  const role = ($$('[name=eurole]').find((r) => r.checked) || {}).value || editingUser.role;
  try { await setDoc(doc(db, 'bjusers', editingUser.uid), { role, ws: $('euWs').value }, { merge: true }); modal('mEditUser', false); toast('Perubahan disimpan ✅'); }
  catch (e) { $('euErr').textContent = 'Gagal: ' + (e.message || e.code); }
};
$('euToggle').onclick = async () => {
  const on = editingUser.active === false;
  if (!on && !confirm(`Nonaktifkan ${editingUser.email}? ID ini langsung tidak bisa membuka data lagi.`)) return;
  try { await setDoc(doc(db, 'bjusers', editingUser.uid), { active: on }, { merge: true }); modal('mEditUser', false); toast(on ? 'ID diaktifkan ✅' : 'ID dinonaktifkan ⛔'); }
  catch (e) { $('euErr').textContent = 'Gagal: ' + (e.message || e.code); }
};
$('euReset').onclick = async () => {
  try { await sendPasswordResetEmail(auth, editingUser.email); toast(`Email reset password dikirim ke ${editingUser.email}`); }
  catch (e) { $('euErr').textContent = 'Gagal kirim email reset (email harus asli & aktif): ' + (e.message || e.code); }
};

// ---------- menu akun + ganti password ----------
$('btnAccount').onclick = (e) => { e.stopPropagation(); $('accMenu').classList.toggle('hide'); };
document.addEventListener('click', () => $('accMenu').classList.add('hide'));
$('miLogout').onclick = async () => { if (confirm('Keluar dari panel?')) await signOut(auth); };
$('miPass').onclick = () => { $('cpOld').value = ''; $('cpNew').value = ''; $('cpNew2').value = ''; $('cpErr').textContent = ''; strength(''); modal('mPass', true); };
function strength(p) {
  let sc = 0; if (p.length >= 8) sc++; if (p.length >= 12) sc++; if (/[A-Z]/.test(p) && /[a-z]/.test(p)) sc++; if (/\d/.test(p)) sc++; if (/[^\w]/.test(p)) sc++;
  const lv = sc <= 2 ? ['lemah', 'var(--red)', 33] : sc <= 3 ? ['sedang', 'var(--amber)', 66] : ['kuat', 'var(--green)', 100];
  $('cpBar').style.width = (p ? lv[2] : 0) + '%'; $('cpBar').style.background = lv[1];
  $('cpLvl').textContent = p ? lv[0] : '-';
}
$('cpNew').addEventListener('input', (e) => strength(e.target.value));
$('cpSave').onclick = async () => {
  const o = $('cpOld').value, n = $('cpNew').value, n2 = $('cpNew2').value;
  if (n.length < 8) { $('cpErr').textContent = 'Password baru minimal 8 karakter.'; return; }
  if (n !== n2) { $('cpErr').textContent = 'Ulangi password tidak sama.'; return; }
  $('cpSave').disabled = true;
  try {
    const u = auth.currentUser;
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, o));
    await updatePassword(u, n);
    modal('mPass', false);
    toast('Password berhasil diganti ✅ Ekstensi di laptop perlu login ulang dengan password baru.');
  } catch (e) {
    const c = e.code || '';
    $('cpErr').textContent = c.includes('invalid') || c.includes('wrong') ? 'Password lama salah.' : c.includes('weak') ? 'Password baru terlalu lemah.' : 'Gagal: ' + (e.message || c);
  } finally { $('cpSave').disabled = false; }
};


// =====================================================================
// ======================  FITUR v5.1  =================================
// =====================================================================

// ---------- Brankas: isi otomatis dari laporan blast & riwayat ----------
const vaultPending = new Set();
let vaultT;
function syncVault() { clearTimeout(vaultT); vaultT = setTimeout(doSyncVault, 800); }
async function doSyncVault() {
  if (!curWS || document.body.classList.contains('ws-blocked') || !auth.currentUser) return;
  const sources = [];
  for (const h of hist) if (h && h.id) sources.push({ id: h.id, name: h.name, log: h.log || [] });
  if (job && run && run.jobId === job.id) sources.push({ id: job.id, name: job.name, log: run.log || [] });
  const upd = new Map();
  for (const src of sources) {
    for (const l of src.log) {
      if (l.s !== 'ok' || !l.p) continue;
      const cur = upd.get(l.p) || vault.get(l.p) || { p: l.p, n: '', jobs: [], lastName: '', lastAt: 0 };
      if ((cur.jobs || []).includes(src.id)) continue;
      const at = Date.parse(String(l.t || '').replace(' ', 'T')) || Date.now();
      const next = { ...cur, n: l.n || cur.n || '', jobs: [...(cur.jobs || []), src.id].slice(-50) };
      if (at >= (cur.lastAt || 0)) { next.lastAt = at; next.lastName = src.name || ''; }
      upd.set(l.p, next);
    }
  }
  const todo = [...upd.entries()].filter(([p]) => !vaultPending.has(p));
  for (let i = 0; i < todo.length; i += 50) {
    const chunk = todo.slice(i, i + 50);
    chunk.forEach(([p]) => vaultPending.add(p));
    await Promise.all(chunk.map(([p, d]) => setDoc(doc(db, 'ws', curWS, 'vault', p), d).catch(() => {}).finally(() => vaultPending.delete(p))));
  }
}

const fmtDate = (t) => t ? new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '';
let vq = '';
function renderVault() {
  const all = [...vault.values()].sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
  $('vaultCount').textContent = `${all.length} nomor`;
  const q2 = vq.toLowerCase();
  const rows = all.filter((v) => !q2 || v.p.includes(q2) || String(v.n || '').toLowerCase().includes(q2));
  $('vaultBody').innerHTML = rows.length ? rows.slice(0, 300).map((v) => `<tr><td>${esc(v.p)}</td><td>${esc(v.n || '—')}</td><td>${esc(v.lastName || '')}${v.lastAt ? ' · ' + fmtDate(v.lastAt) : ''}</td><td>${(v.jobs || []).length}×</td></tr>`).join('')
    + (rows.length > 300 ? `<tr><td colspan="4" class="empty">+${rows.length - 300} nomor lagi (pakai pencarian atau Export CSV)</td></tr>` : '')
    : `<tr><td colspan="4" class="empty">${all.length ? 'Tidak ada yang cocok.' : 'Brankas masih kosong. Nomor yang berhasil di-blast otomatis masuk ke sini.'}</td></tr>`;
}
$('vaultSearch').addEventListener('input', (e) => { vq = e.target.value.trim(); renderVault(); });
$('btnVaultExport').onclick = () => {
  const all = [...vault.values()].sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
  if (!all.length) return toast('Brankas masih kosong.', true);
  const qq = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['nomor', 'nama', 'blast terakhir', 'tanggal', 'jumlah blast'], ...all.map((v) => [v.p, v.n || '', v.lastName || '', v.lastAt ? new Date(v.lastAt).toLocaleString('sv') : '', (v.jobs || []).length])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(qq).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = `brankas-${(wsInfo(curWS).name || 'blast').replace(/[^\w-]+/g, '_')}-${today()}.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

// ---------- tanda "sudah pernah di-blast" di daftar nomor ----------
let tagT;
function renderTagsSoon() { clearTimeout(tagT); tagT = setTimeout(renderTags, 300); }
function renderTags() {
  const { out } = parseList(draft.list);
  const old = out.filter((c) => vault.has(c.p));
  $('vsTotal').textContent = out.length;
  $('vsOld').textContent = old.length;
  $('vsNew').textContent = out.length - old.length;
  const w = $('vaultWarn');
  w.classList.toggle('hide', !old.length);
  w.textContent = old.length ? `⚠️ ${old.length} nomor di daftar ini sudah pernah di-blast (ada di Brankas).` : '';
  const shown = out.slice(0, 300);
  $('tagList').innerHTML = shown.map((c) => {
    const v = vault.get(c.p);
    return `<div class="tl"><span>${esc(c.p)}</span><span class="nm">${esc(c.n || '')}</span>${v
      ? `<span class="vt old" title="${esc(v.lastName || '')}">sudah di-blast${v.lastAt ? ' · ' + fmtDate(v.lastAt) : ''}${(v.jobs || []).length > 1 ? ' · ' + v.jobs.length + '×' : ''}</span>`
      : '<span class="vt new">belum pernah</span>'}</div>`;
  }).join('');
  $('tagMore').textContent = out.length > 300 ? `Menampilkan 300 dari ${out.length} nomor` : '';
  $('btnDropOld').disabled = !old.length;
}
$('btnDropOld').onclick = () => {
  const lines = String(draft.list || '').split(/\r?\n/);
  const keep = lines.filter((line) => {
    const t = line.trim(); if (!t) return false;
    const p = normPhone(t.split(/[,;\t]/)[0]);
    return !vault.has(p);
  });
  const removed = parseList(draft.list).out.length - parseList(keep.join('\n')).out.length;
  if (!removed) return toast('Tidak ada nomor yang sudah di-blast.', true);
  if (!confirm(`Buang ${removed} nomor yang sudah pernah di-blast dari daftar?`)) return;
  $('list').value = keep.join('\n'); draft.list = $('list').value; saveDraft();
  renderCheck(); renderEstimate(); renderTags();
  toast(`${removed} nomor dibuang dari daftar.`);
};

// ---------- Auto Save Kontak: pilihan simpan ----------
function renderSaveMode() {
  $$('#saveMode button').forEach((b) => b.classList.toggle('on', b.dataset.sm === (S.saveMode || 'wa')));
}
$$('#saveMode button').forEach((b) => (b.onclick = () => {
  if (!canEdit()) return;
  S.saveMode = b.dataset.sm; saveSettings(); renderSaveMode();
}));
const _renderSettings = renderSettings;
renderSettings = function () { _renderSettings(); renderSaveMode(); };
