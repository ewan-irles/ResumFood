/* ResumFood — journal alimentaire, symptômes et stress.
   Tout est stocké localement (IndexedDB). Aucune donnée n'est envoyée sur Internet.
   Aucune librairie : l'export PDF et JPG est dessiné sur <canvas>. */
'use strict';

/* =========================================================
   1. Stockage : IndexedDB
   ========================================================= */
const DB_NAME = 'resumfood', STORE = 'days', META = 'meta';
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'date' });
      if (!d.objectStoreNames.contains(META)) d.createObjectStore(META);
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
  });
}
const getDay = date => tx(STORE, 'readonly', s => s.get(date));
const putDay = entry => tx(STORE, 'readwrite', s => s.put(entry));
const delDay = date => tx(STORE, 'readwrite', s => s.delete(date));
const allDays = () => tx(STORE, 'readonly', s => s.getAll());
const getMeta = k => tx(META, 'readonly', s => s.get(k));
const setMeta = (k, v) => tx(META, 'readwrite', s => s.put(v, k));

/* =========================================================
   2. Dates (en heure locale : jamais toISOString, qui passe en UTC)
   ========================================================= */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());
const fmtLong = s => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(parse(s));
const fmtShort = s => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(parse(s));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fmtDayMonth = s => cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(parse(s)));
const monthShort = s => new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(parse(s)).replace('.', '');

/* =========================================================
   3. Modèle d'une journée
   ========================================================= */
const MEALS = [
  { k: 'matin', label: 'Petit-déjeuner' },
  { k: 'midi', label: 'Déjeuner' },
  { k: 'gouter', label: 'Goûter' },
  { k: 'soir', label: 'Dîner' },
];
const STRESS_LABELS = ['Serein', 'Léger', 'Modéré', 'Marqué', 'Fort', 'Intense'];
const blank = date => ({
  date,
  meals: { matin: { text: '', time: '' }, midi: { text: '', time: '' }, gouter: { text: '', time: '' }, soir: { text: '', time: '' } },
  symptoms: { has: null, text: '' },
  stress: { level: null, text: '' },
  updatedAt: 0,
});
const isEmpty = e => !e || (MEALS.every(m => !e.meals[m.k].text.trim() && !e.meals[m.k].time)
  && e.symptoms.has === null && !e.symptoms.text.trim() && e.stress.level === null && !e.stress.text.trim());
const filledCount = e => MEALS.filter(m => e.meals[m.k].text.trim()).length
  + (e.symptoms.has !== null || e.symptoms.text.trim() ? 1 : 0)
  + (e.stress.level !== null || e.stress.text.trim() ? 1 : 0);

/* =========================================================
   4. Petits utilitaires d'interface
   ========================================================= */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('is-on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('is-on'), 2600);
}
function setStatus(kind, txt) { const s = $('#saveStatus'); s.className = 'status ' + (kind ? 'is-' + kind : ''); s.textContent = txt; }
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/* =========================================================
   5. Vue « Journal »
   ========================================================= */
let cur = today();      // date affichée
let entry = blank(cur); // données en cours d'édition
let saveT = null;

async function loadDay(date) {
  await flushSave();
  cur = date;
  entry = (await getDay(date)) || blank(date);
  render();
}

function render() {
  const t = today();
  $('#dayLabel').textContent = fmtDayMonth(cur);
  $('#dayKicker').textContent = cur === t ? "Aujourd'hui" : cur === addDays(t, -1) ? 'Hier' : parse(cur).getFullYear();
  $('#datePick').value = cur;
  $('#datePick').max = t;
  $('#nextDay').disabled = cur >= t;
  $('#nextDay').style.opacity = cur >= t ? .35 : 1;
  $('#goToday').hidden = cur === t;

  for (const card of $$('.meal')) {
    const m = entry.meals[card.dataset.meal];
    card.querySelector('textarea').value = m.text;
    card.querySelector('.time').value = m.time;
  }
  $$('#cardSymptoms .seg button').forEach(b => b.setAttribute('aria-checked', String(entry.symptoms.has !== null && String(entry.symptoms.has) === b.dataset.sym)));
  $('#symText').value = entry.symptoms.text;
  $$('#cardStress .scale button').forEach(b => b.setAttribute('aria-checked', String(entry.stress.level === +b.dataset.lvl)));
  $('#stressText').value = entry.stress.text;
  refreshProgress();
  setStatus(entry.updatedAt ? 'ok' : '', entry.updatedAt ? 'Enregistré' : '');
}

function refreshProgress() {
  const n = filledCount(entry);
  $('#progressBar').style.width = (n / 6 * 100) + '%';
  $('#progressTxt').textContent = `${n} / 6 rubriques remplies`;
  for (const card of $$('.meal')) card.classList.toggle('is-filled', !!entry.meals[card.dataset.meal].text.trim());
  $('#cardSymptoms').classList.toggle('is-filled', entry.symptoms.has !== null);
  $('#cardStress').classList.toggle('is-filled', entry.stress.level !== null);
}

// Sauvegarde automatique, 400 ms après la dernière frappe (« debounce »)
function scheduleSave() {
  refreshProgress();
  setStatus('busy', 'Enregistrement…');
  clearTimeout(saveT);
  saveT = setTimeout(doSave, 400);
}
async function doSave() {
  saveT = null;
  try {
    if (isEmpty(entry)) { await delDay(entry.date); entry.updatedAt = 0; setStatus('', ''); return; }
    entry.updatedAt = Date.now();
    await putDay(structuredClone(entry));
    const d = new Date();
    setStatus('ok', `Enregistré ${pad(d.getHours())}:${pad(d.getMinutes())}`);
  } catch (e) {
    setStatus('', 'Erreur');
    toast("Impossible d'enregistrer : " + e.message);
  }
}
async function flushSave() { if (saveT) { clearTimeout(saveT); await doSave(); } }

function bindJournal() {
  for (const card of $$('.meal')) {
    const k = card.dataset.meal;
    card.querySelector('textarea').addEventListener('input', e => { entry.meals[k].text = e.target.value; scheduleSave(); });
    card.querySelector('.time').addEventListener('input', e => { entry.meals[k].time = e.target.value; scheduleSave(); });
  }
  $$('#cardSymptoms .seg button').forEach(b => b.addEventListener('click', () => {
    const v = b.dataset.sym === 'true';
    entry.symptoms.has = entry.symptoms.has === v ? null : v; // re-toucher = désélectionner
    render(); scheduleSave();
    if (entry.symptoms.has) $('#symText').focus();
  }));
  $('#symText').addEventListener('input', e => {
    entry.symptoms.text = e.target.value;
    if (e.target.value.trim() && entry.symptoms.has === null) { entry.symptoms.has = true; render(); }
    scheduleSave();
  });
  $$('#cardStress .scale button').forEach(b => b.addEventListener('click', () => {
    const v = +b.dataset.lvl;
    entry.stress.level = entry.stress.level === v ? null : v;
    render(); scheduleSave();
  }));
  $('#stressText').addEventListener('input', e => { entry.stress.text = e.target.value; scheduleSave(); });

  $('#prevDay').addEventListener('click', () => loadDay(addDays(cur, -1)));
  $('#nextDay').addEventListener('click', () => { if (cur < today()) loadDay(addDays(cur, 1)); });
  $('#goToday').addEventListener('click', () => loadDay(today()));
  $('#datePick').addEventListener('change', e => { if (e.target.value) loadDay(e.target.value > today() ? today() : e.target.value); });
  // Android : ouvre le sélecteur de date au toucher du libellé
  $('.datebar__label').addEventListener('click', e => { try { $('#datePick').showPicker(); e.preventDefault(); } catch { /* ancien navigateur : l'input invisible prend le clic */ } });

  // Sauvegarde immédiate si l'appli passe en arrière-plan
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
}

/* =========================================================
   6. Navigation par onglets
   ========================================================= */
async function show(view) {
  await flushSave();
  $$('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + view));
  $$('.tab').forEach(t => {
    const on = t.dataset.view === view;
    t.classList.toggle('is-active', on);
    on ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  if (view === 'histo') renderHisto();
  if (view === 'export') updateRangeInfo();
  if (view === 'journal') loadDay(cur);
}

/* =========================================================
   7. Vue « Historique »
   ========================================================= */
async function renderHisto() {
  const days = (await allDays()).filter(e => !isEmpty(e)).sort((a, b) => b.date.localeCompare(a.date));
  const list = $('#histoList');
  const withSym = days.filter(d => d.symptoms.has).length;
  const lv = days.filter(d => d.stress.level !== null).map(d => d.stress.level);
  const avg = lv.length ? (lv.reduce((a, b) => a + b, 0) / lv.length).toFixed(1).replace('.', ',') : '–';
  $('#histoStats').innerHTML = `
    <div class="stat"><b>${days.length}</b><span>jours remplis</span></div>
    <div class="stat"><b>${withSym}</b><span>avec symptômes</span></div>
    <div class="stat"><b>${avg}</b><span>stress moyen /5</span></div>`;
  if (!days.length) { list.innerHTML = '<li class="empty">Aucun jour enregistré pour l\'instant.<br>Commencez par l\'onglet Journal.</li>'; return; }
  list.innerHTML = days.map(e => {
    const d = parse(e.date);
    const dots = MEALS.map(m => `<i class="${e.meals[m.k].text.trim() ? 'on' : ''}"></i>`).join('');
    const sub = MEALS.map(m => e.meals[m.k].text.trim()).filter(Boolean).join(' · ') || 'Aucun repas noté';
    const sym = e.symptoms.has === true ? '<span class="badge badge--sym">Symptômes</span>'
      : e.symptoms.has === false ? '<span class="badge badge--ok">Aucun symptôme</span>' : '';
    const st = e.stress.level !== null ? `<span class="badge badge--s">Stress ${e.stress.level}/5</span>` : '';
    return `<li><button class="hrow" data-date="${e.date}">
      <span class="hrow__day"><b>${d.getDate()}</b><small>${monthShort(e.date)}</small></span>
      <span class="hrow__body"><span class="hrow__title">${fmtDayMonth(e.date)}</span>
        <span class="hrow__sub">${esc(sub)}</span><span class="dots">${dots}</span></span>
      <span class="hrow__side">${sym}${st}</span></button></li>`;
  }).join('');
  list.querySelectorAll('.hrow').forEach(b => b.addEventListener('click', () => { cur = b.dataset.date; show('journal'); }));
}

/* =========================================================
   8. Rendu du compte rendu sur canvas (pages A4)
   ========================================================= */
const PAGE = { w: 1240, h: 1754, m: 80 };   // A4 à 150 ppp
const FONT = 'Roboto, "Segoe UI", Arial, sans-serif';
const C = { navy: '#00226C', sky: '#2AAFD3', skyBg: '#E8F6FB', line: '#D5DCE6', text: '#161616', muted: '#5B6474', red: '#C9191E', redBg: '#FDECEC', green: '#3D6B10', greenBg: '#EEF7E3', zebra: '#F7F9FC' };
const STRESS_COL = ['#4E9A2E', '#7DB33A', '#B79A1C', '#E0802F', '#D2582B', '#C9191E'];

function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split(/\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = '';
    for (let w of words) {
      // mot trop long : on le coupe
      while (ctx.measureText(w).width > maxW) {
        let i = w.length; while (i > 1 && ctx.measureText(w.slice(0, i)).width > maxW) i--;
        if (line) { out.push(line); line = ''; }
        out.push(w.slice(0, i)); w = w.slice(i);
      }
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; } else line = test;
    }
    out.push(line);
  }
  while (out.length > 1 && out[out.length - 1] === '') out.pop();
  return out;
}
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

async function buildReport(from, to) {
  const all = (await allDays()).filter(e => e.date >= from && e.date <= to && !isEmpty(e)).sort((a, b) => a.date.localeCompare(b.date));
  if (!all.length) return null;
  const patient = (await getMeta('patient')) || '', doctor = (await getMeta('doctor')) || '';
  const pages = [];
  const { w: W, h: H, m: M } = PAGE;
  const CW = W - 2 * M, LABEL_W = 250, PADX = 18, PADY = 14, LH = 30;
  const BOTTOM = H - M - 50; // place réservée au pied de page
  let ctx, y;

  function newPage(first) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    ctx = cv.getContext('2d'); pages.push(cv);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    // bandeau
    ctx.fillStyle = C.navy; ctx.fillRect(0, 0, W, first ? 150 : 90);
    ctx.fillStyle = C.sky; ctx.fillRect(0, first ? 150 : 90, W, 6);
    ctx.fillStyle = '#fff'; ctx.font = `700 ${first ? 46 : 32}px ${FONT}`;
    ctx.fillText('ResumFood', M, first ? 34 : 26);
    ctx.font = `400 ${first ? 24 : 20}px ${FONT}`; ctx.fillStyle = '#C9D4EA';
    const sub = 'Journal alimentaire, symptômes et stress';
    if (first) ctx.fillText(sub, M, 94);
    else { ctx.textAlign = 'right'; ctx.fillText(`${fmtShort(from)} – ${fmtShort(to)}`, W - M, 34); ctx.textAlign = 'left'; }
    y = (first ? 156 : 96) + 36;
  }

  // ---------- Page 1 : en-tête + synthèse ----------
  newPage(true);
  ctx.fillStyle = C.text; ctx.font = `700 30px ${FONT}`;
  ctx.fillText('Compte rendu pour le médecin', M, y); y += 50;
  ctx.font = `400 22px ${FONT}`; ctx.fillStyle = C.muted;
  const info = [
    ['Période', `du ${fmtLong(from)} au ${fmtLong(to)}`],
    patient && ['Patient', patient],
    doctor && ['Médecin', doctor],
    ['Édité le', fmtLong(today())],
  ].filter(Boolean);
  for (const [k, v] of info) {
    ctx.font = `700 22px ${FONT}`; ctx.fillStyle = C.muted; ctx.fillText(k, M, y);
    ctx.font = `400 22px ${FONT}`; ctx.fillStyle = C.text; ctx.fillText(v, M + 150, y); y += 34;
  }
  y += 16;
  // cartes de synthèse
  const total = Math.round((parse(to) - parse(from)) / 864e5) + 1;
  const withSym = all.filter(d => d.symptoms.has).length;
  const lv = all.filter(d => d.stress.level !== null).map(d => d.stress.level);
  const avg = lv.length ? (lv.reduce((a, b) => a + b, 0) / lv.length).toFixed(1).replace('.', ',') : '–';
  const boxes = [[`${all.length} / ${total}`, 'jours renseignés'], [String(withSym), 'jours avec symptômes'], [`${avg} / 5`, 'stress moyen']];
  const bw = (CW - 2 * 20) / 3;
  boxes.forEach(([v, l], i) => {
    const x = M + i * (bw + 20);
    rrect(ctx, x, y, bw, 110, 14); ctx.fillStyle = C.skyBg; ctx.fill();
    ctx.fillStyle = C.navy; ctx.font = `700 40px ${FONT}`; ctx.textAlign = 'center';
    ctx.fillText(v, x + bw / 2, y + 18);
    ctx.fillStyle = C.muted; ctx.font = `400 20px ${FONT}`; ctx.fillText(l, x + bw / 2, y + 72);
    ctx.textAlign = 'left';
  });
  y += 150;

  // ---------- Journées ----------
  function dayHeader(e, cont) {
    rrect(ctx, M, y, CW, 54, [12, 12, 0, 0]); ctx.fillStyle = C.navy; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `700 24px ${FONT}`;
    const t = fmtLong(e.date); ctx.fillText(t.charAt(0).toUpperCase() + t.slice(1) + (cont ? ' (suite)' : ''), M + PADX, y + 14);
    y += 54;
  }
  function rowsFor(e) {
    const rows = MEALS.map(m => {
      const v = e.meals[m.k];
      return { label: m.label, time: v.time, text: v.text.trim() || '—', muted: !v.text.trim() };
    });
    const s = e.symptoms;
    rows.push({ label: 'Symptômes', badge: s.has === true ? ['Oui', C.red, C.redBg] : s.has === false ? ['Aucun', C.green, C.greenBg] : null,
      text: s.text.trim() || (s.has === null ? '—' : ''), muted: !s.text.trim() });
    const st = e.stress;
    rows.push({ label: 'Stress', badge: st.level !== null ? [`${st.level}/5 · ${STRESS_LABELS[st.level]}`, '#fff', STRESS_COL[st.level]] : null,
      text: st.text.trim() || (st.level === null ? '—' : ''), muted: !st.text.trim() });
    return rows;
  }
  function measureRow(r) {
    ctx.font = `400 22px ${FONT}`;
    const lines = r.text ? wrap(ctx, r.text, CW - LABEL_W - 2 * PADX) : [];
    const badgeH = r.badge ? 38 : 0;
    const textH = lines.length * LH;
    return { lines, h: Math.max(LH + 2 * PADY + (r.time ? 26 : 0), badgeH + (lines.length && badgeH ? 8 : 0) + textH + 2 * PADY) };
  }
  function drawRow(r, mr, zebra) {
    const x = M;
    if (zebra) { ctx.fillStyle = C.zebra; ctx.fillRect(x, y, CW, mr.h); }
    ctx.strokeStyle = C.line; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + mr.h); ctx.moveTo(x + CW, y); ctx.lineTo(x + CW, y + mr.h);
    ctx.moveTo(x + LABEL_W, y); ctx.lineTo(x + LABEL_W, y + mr.h);
    ctx.moveTo(x, y + mr.h); ctx.lineTo(x + CW, y + mr.h);
    ctx.stroke();
    ctx.fillStyle = C.navy; ctx.font = `700 22px ${FONT}`; ctx.fillText(r.label, x + PADX, y + PADY + 2);
    if (r.time) { ctx.fillStyle = C.muted; ctx.font = `400 19px ${FONT}`; ctx.fillText(r.time.replace(':', ' h '), x + PADX, y + PADY + 32); }
    let ty = y + PADY;
    const tx0 = x + LABEL_W + PADX;
    if (r.badge) {
      const [txt, fg, bg] = r.badge;
      ctx.font = `700 20px ${FONT}`; const bw = ctx.measureText(txt).width + 28;
      rrect(ctx, tx0, ty, bw, 34, 8); ctx.fillStyle = bg; ctx.fill();
      ctx.fillStyle = fg; ctx.fillText(txt, tx0 + 14, ty + 7);
      ty += 38 + (mr.lines.length ? 8 : 0);
    }
    ctx.font = `400 22px ${FONT}`; ctx.fillStyle = r.muted ? '#9AA3B2' : C.text;
    for (const l of mr.lines) { ctx.fillText(l, tx0, ty + 3); ty += LH; }
    y += mr.h;
  }

  for (const e of all) {
    const rows = rowsFor(e);
    const ms = rows.map(measureRow);
    const blockH = 54 + ms.reduce((a, m) => a + m.h, 0);
    // la journée tient-elle entière sur la page ? sinon on passe à la suivante
    // (si elle tient sur une page neuve, on la déplace entière ; sinon on garde au moins l'en-tête + 1 ligne)
    const fresh = 96 + 36; // haut utile d'une page de suite
    if (y + blockH > BOTTOM && (blockH <= BOTTOM - fresh || y + 54 + ms[0].h > BOTTOM)) newPage(false);
    dayHeader(e, false);
    rows.forEach((r, i) => {
      if (y + ms[i].h > BOTTOM) { newPage(false); dayHeader(e, true); }
      drawRow(r, ms[i], i % 2 === 1);
    });
    y += 28;
  }

  // ---------- Pieds de page (une fois le nombre de pages connu) ----------
  pages.forEach((cv, i) => {
    const c = cv.getContext('2d'); c.textBaseline = 'top';
    c.strokeStyle = C.line; c.lineWidth = 2; c.beginPath(); c.moveTo(M, H - M - 20); c.lineTo(W - M, H - M - 20); c.stroke();
    c.fillStyle = C.muted; c.font = `400 18px ${FONT}`;
    c.fillText('Document personnel établi par le patient avec ResumFood. Ne remplace pas un avis médical.', M, H - M);
    c.textAlign = 'right'; c.fillText(`Page ${i + 1} / ${pages.length}`, W - M, H - M); c.textAlign = 'left';
  });
  return pages;
}

/* =========================================================
   9. Fabrication d'un vrai fichier PDF à partir des pages JPEG
   Un PDF n'est « que » du texte structuré : des objets numérotés,
   une table d'adresses (xref) et une fin de fichier. On y glisse
   chaque page comme une image JPEG (filtre DCTDecode).
   ========================================================= */
function pdfFromJpegs(imgs) {
  const bytes = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
  const chunks = []; let len = 0; const offs = [];
  const push = b => { if (typeof b === 'string') b = bytes(b); chunks.push(b); len += b.length; };
  const obj = (id, body) => { offs[id] = len; push(id + ' 0 obj\n'); body(); push('\nendobj\n'); };
  const PW = 595.28, PH = 841.89; // A4 en points
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push('<< /Type /Pages /Kids [' + imgs.map((_, i) => (3 + 3 * i) + ' 0 R').join(' ') + '] /Count ' + imgs.length + ' >>'));
  imgs.forEach((im, i) => {
    const p = 3 + 3 * i, c = p + 1, x = p + 2;
    obj(p, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im${i} ${x} 0 R >> >> /Contents ${c} 0 R >>`));
    const cs = `q ${PW} 0 0 ${PH} 0 0 cm /Im${i} Do Q`;
    obj(c, () => push(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(x, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`);
      push(im.bytes); push('\nendstream');
    });
  });
  const total = 3 + 3 * imgs.length, xref = len;
  let s = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) s += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  s += `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  push(s);
  return new Blob(chunks, { type: 'application/pdf' });
}
const toJpeg = cv => new Promise(res => cv.toBlob(res, 'image/jpeg', 0.9));

/* =========================================================
   10. Vue « Export »
   ========================================================= */
let files = []; // fichiers prêts à partager / télécharger

function setPreset(days) {
  $$('#presets .chip').forEach(c => c.classList.toggle('is-on', +c.dataset.days === days));
  if (days > 0) { $('#to').value = today(); $('#from').value = addDays(today(), -(days - 1)); }
  updateRangeInfo();
}
async function updateRangeInfo() {
  const f = $('#from').value, t = $('#to').value;
  if (!f || !t) return;
  if (f > t) { $('#rangeInfo').textContent = 'La date de début doit précéder la date de fin.'; return; }
  const n = (await allDays()).filter(e => e.date >= f && e.date <= t && !isEmpty(e)).length;
  $('#rangeInfo').textContent = n ? `${n} jour${n > 1 ? 's' : ''} renseigné${n > 1 ? 's' : ''} sur cette période.` : 'Aucun jour renseigné sur cette période.';
}

async function generate(kind) {
  const f = $('#from').value, t = $('#to').value;
  if (!f || !t || f > t) { toast('Vérifiez la période.'); return; }
  const btns = [$('#mkPdf'), $('#mkJpg')]; btns.forEach(b => b.disabled = true);
  try {
    await flushSave();
    const pages = await buildReport(f, t);
    if (!pages) { toast('Aucune donnée sur cette période.'); return; }
    const base = `ResumFood_${f}_au_${t}`;
    const jpgs = await Promise.all(pages.map(toJpeg));
    if (kind === 'pdf') {
      const imgs = await Promise.all(jpgs.map(async (b, i) => ({ bytes: new Uint8Array(await b.arrayBuffer()), w: pages[i].width, h: pages[i].height })));
      files = [new File([pdfFromJpegs(imgs)], base + '.pdf', { type: 'application/pdf' })];
    } else {
      files = jpgs.map((b, i) => new File([b], pages.length > 1 ? `${base}_p${i + 1}.jpg` : base + '.jpg', { type: 'image/jpeg' }));
    }
    // aperçu
    const th = $('#thumbs'); th.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src)); th.innerHTML = '';
    jpgs.forEach((b, i) => { const im = new Image(); im.src = URL.createObjectURL(b); im.alt = `Aperçu page ${i + 1}`; th.appendChild(im); });
    $('#resultTitle').textContent = kind === 'pdf' ? 'PDF prêt' : (files.length > 1 ? `${files.length} images JPG prêtes` : 'Image JPG prête');
    $('#resultSub').textContent = `${pages.length} page${pages.length > 1 ? 's' : ''} · ${fmtShort(f)} au ${fmtShort(t)}`;
    $('#doShare').hidden = !(navigator.canShare && navigator.canShare({ files }));
    $('#result').hidden = false;
    $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    toast('Erreur pendant la génération : ' + e.message);
  } finally { btns.forEach(b => b.disabled = false); }
}

function download(file) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function bindExport() {
  $$('#presets .chip').forEach(c => c.addEventListener('click', () => setPreset(+c.dataset.days)));
  ['#from', '#to'].forEach(s => $(s).addEventListener('change', () => {
    $$('#presets .chip').forEach(c => c.classList.toggle('is-on', c.dataset.days === '0')); updateRangeInfo();
  }));
  $('#mkPdf').addEventListener('click', () => generate('pdf'));
  $('#mkJpg').addEventListener('click', () => generate('jpg'));
  $('#doShare').addEventListener('click', async () => {
    try { await navigator.share({ files, title: 'ResumFood', text: 'Mon journal alimentaire ResumFood' }); }
    catch (e) { if (e.name !== 'AbortError') toast('Partage impossible, utilisez Télécharger.'); }
  });
  $('#doSave').addEventListener('click', async () => {
    for (const f of files) { download(f); await new Promise(r => setTimeout(r, 400)); }
    toast(files.length > 1 ? 'Fichiers enregistrés dans Téléchargements' : 'Fichier enregistré dans Téléchargements');
  });
  setPreset(7);
}

/* =========================================================
   11. Vue « Réglages » : identité, sauvegarde, effacement
   ========================================================= */
async function bindSettings() {
  $('#patientName').value = (await getMeta('patient')) || '';
  $('#doctorName').value = (await getMeta('doctor')) || '';
  $('#patientName').addEventListener('change', e => setMeta('patient', e.target.value.trim()));
  $('#doctorName').addEventListener('change', e => setMeta('doctor', e.target.value.trim()));

  // Demande au navigateur de ne pas effacer nos données quand la mémoire manque
  if (navigator.storage && navigator.storage.persist) {
    const ok = (await navigator.storage.persisted()) || (await navigator.storage.persist());
    $('#persistInfo').textContent = ok ? '✓ Stockage protégé : Chrome ne supprimera pas ces données de lui-même.' : 'Astuce : installez l\'appli sur l\'écran d\'accueil pour mieux protéger les données.';
  }

  $('#backup').addEventListener('click', async () => {
    await flushSave();
    const data = { app: 'ResumFood', version: 1, exportedAt: new Date().toISOString(),
      patient: (await getMeta('patient')) || '', doctor: (await getMeta('doctor')) || '', days: await allDays() };
    download(new File([JSON.stringify(data, null, 2)], `ResumFood_sauvegarde_${today()}.json`, { type: 'application/json' }));
    await setMeta('lastBackup', Date.now());
    toast('Sauvegarde enregistrée dans Téléchargements');
  });

  $('#restore').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.app !== 'ResumFood' || !Array.isArray(data.days)) throw new Error('fichier non reconnu');
      let n = 0;
      for (const d of data.days) {
        if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
        const clean = blank(d.date), str = v => (typeof v === 'string' ? v : '');
        for (const m of MEALS) { const v = (d.meals || {})[m.k] || {}; clean.meals[m.k] = { text: str(v.text), time: str(v.time) }; }
        const sy = d.symptoms || {}, st = d.stress || {};
        clean.symptoms = { has: typeof sy.has === 'boolean' ? sy.has : null, text: str(sy.text) };
        clean.stress = { level: Number.isInteger(st.level) && st.level >= 0 && st.level <= 5 ? st.level : null, text: str(st.text) };
        clean.updatedAt = +d.updatedAt || 0;
        const ex = await getDay(d.date);
        if (!ex || (clean.updatedAt || 0) >= (ex.updatedAt || 0)) { await putDay(clean); n++; } // la version la plus récente gagne
      }
      if (data.patient && !(await getMeta('patient'))) { await setMeta('patient', data.patient); $('#patientName').value = data.patient; }
      if (data.doctor && !(await getMeta('doctor'))) { await setMeta('doctor', data.doctor); $('#doctorName').value = data.doctor; }
      toast(`${n} jour${n > 1 ? 's' : ''} restauré${n > 1 ? 's' : ''}`);
      entry = (await getDay(cur)) || blank(cur);
    } catch (err) { toast('Restauration impossible : ' + err.message); }
  });

  $('#wipe').addEventListener('click', async () => {
    if (!confirm('Effacer définitivement tout le journal de ce téléphone ?')) return;
    if (!confirm('Dernière vérification : avez-vous fait une sauvegarde ? Cette action est irréversible.')) return;
    clearTimeout(saveT); saveT = null;
    await tx(STORE, 'readwrite', s => s.clear());
    entry = blank(cur);
    toast('Toutes les données ont été effacées');
  });
}

/* =========================================================
   12. Démarrage
   ========================================================= */
$$('.tab').forEach(t => t.addEventListener('click', () => show(t.dataset.view)));
bindJournal();
bindExport();
bindSettings();
loadDay(today());

// Mode hors ligne (service worker propre à ResumFood)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch(() => {});
