/* ResumFood v3 — journal alimentaire, symptômes et stress.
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
    const t = d.transaction(store, mode), out = fn(t.objectStore(store));
    t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
  });
}
const getRaw = date => tx(STORE, 'readonly', s => s.get(date));
const putDay = entry => tx(STORE, 'readwrite', s => s.put(entry));
const delDay = date => tx(STORE, 'readwrite', s => s.delete(date));
const allRaw = () => tx(STORE, 'readonly', s => s.getAll());
const getMeta = k => tx(META, 'readonly', s => s.get(k));
const setMeta = (k, v) => tx(META, 'readwrite', s => s.put(v, k));
const getDay = async date => { const r = await getRaw(date); return r ? normalize(r) : null; };
const allDays = async () => (await allRaw()).map(normalize).filter(d => !isEmpty(d));

/* =========================================================
   2. Dates (en heure locale : jamais toISOString, qui passe en UTC)
   ========================================================= */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());
const nowHM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fmtLong = s => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(parse(s));
const fmtShort = s => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(parse(s));
const fmtDayMonth = s => cap(new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(parse(s)));
const monthShort = s => new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(parse(s)).replace('.', '');

/* =========================================================
   3. Modèle d'une journée (v2 : ressenti par repas)
   ========================================================= */
const SLOTS = [
  { k: 'matin', label: 'Petit-déjeuner', pict: 'sun', from: 0, short: 'Matin' },
  { k: 'midi', label: 'Déjeuner', pict: 'plate', from: 10.5, short: 'Midi' },
  { k: 'gouter', label: 'Goûter', pict: 'cup', from: 15, short: 'Goûter' },
  { k: 'soir', label: 'Dîner', pict: 'moon', from: 18, short: 'Soir' },
];
const PICTS = {
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  plate: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/><path d="M3 4v5a1.5 1.5 0 003 0V4M4.5 9v11M21 4c-1.6 1-2 4-2 6h2v10"/></svg>',
  cup: '<svg viewBox="0 0 24 24"><path d="M4 9h13v5a5 5 0 01-5 5H9a5 5 0 01-5-5V9zM17 10h1.5a2.5 2.5 0 010 5H17M8 3c-.8 1 .8 2 0 3m4-3c-.8 1 .8 2 0 3"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/></svg>',
};
const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICON_PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
const ICON_CHEV = '<svg class="chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const STRESS_LABELS = ['Serein', 'Léger', 'Modéré', 'Marqué', 'Fort', 'Intense'];
const SYM_PRESETS = ['Ballonnements', 'Maux de ventre', 'Nausée', 'Reflux', 'Diarrhée', 'Constipation', 'Fatigue', 'Maux de tête'];
// Suggestions de départ, avant que l'appli ait appris vos habitudes
const STARTERS = {
  matin: ['Café', 'Thé', 'Tartines', 'Beurre', 'Confiture', 'Céréales', 'Lait', 'Yaourt', 'Jus d\'orange', 'Croissant', 'Fruit', 'Œufs'],
  midi: ['Poulet', 'Riz', 'Pâtes', 'Salade', 'Légumes', 'Steak', 'Poisson', 'Pain', 'Fromage', 'Yaourt', 'Fruit', 'Eau'],
  gouter: ['Fruit', 'Yaourt', 'Biscuits', 'Chocolat', 'Compote', 'Thé', 'Café', 'Gâteau', 'Amandes', 'Pain'],
  soir: ['Soupe', 'Salade', 'Légumes', 'Pâtes', 'Riz', 'Omelette', 'Poisson', 'Poulet', 'Fromage', 'Pain', 'Yaourt', 'Fruit'],
};

const str = v => (typeof v === 'string' ? v : '');
const normKey = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe').replace(/\s+/g, ' ').trim();
const cleanLabel = s => cap(String(s).replace(/\s+/g, ' ').trim().slice(0, 60));
const dedupe = arr => { const seen = new Set(); return arr.filter(x => { const k = normKey(x); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
const splitItems = t => dedupe(t.split(/[,;+\n·]|\bet\b/).map(x => x.trim()).filter(Boolean).map(cleanLabel));

const blankFeel = () => ({ sym: { has: null, tags: [], text: '' }, stress: { level: null, text: '' } });
const blankMeal = () => ({ items: [], note: '', time: '', skipped: false, skipReason: '', ...blankFeel() });
const SKIP_REASONS = ['Pas faim', 'Pas le temps', 'Nausée', 'Volontaire', 'Oubli'];
const blank = date => ({ date, v: 2, meals: Object.fromEntries(SLOTS.map(s => [s.k, blankMeal()])), extra: blankFeel(), updatedAt: 0 });

function normFeel(f) {
  f = f || {}; const s = f.sym || {}, t = f.stress || {};
  return {
    sym: { has: typeof s.has === 'boolean' ? s.has : null, tags: dedupe((Array.isArray(s.tags) ? s.tags : []).filter(x => typeof x === 'string').map(cleanLabel)).slice(0, 20), text: str(s.text) },
    stress: { level: Number.isInteger(t.level) && t.level >= 0 && t.level <= 5 ? t.level : null, text: str(t.text) },
  };
}
// Accepte une journée v1 (ressenti global, repas en texte libre) ou v2, et la remet au propre
function normalize(d) {
  const out = blank(str(d && d.date));
  for (const s of SLOTS) {
    const m = (d.meals || {})[s.k] || {}, o = out.meals[s.k];
    o.time = str(m.time);
    o.skipped = m.skipped === true; o.skipReason = str(m.skipReason).slice(0, 40);
    if (Array.isArray(m.items)) { o.items = dedupe(m.items.filter(x => typeof x === 'string').map(cleanLabel)); o.note = str(m.note); }
    else o.items = splitItems(str(m.text)); // v1 : « café, tartines » devient deux aliments
    Object.assign(o, normFeel(m));
  }
  out.extra = d.v === 2 ? normFeel(d.extra) : normFeel({ sym: d.symptoms, stress: d.stress });
  out.updatedAt = +d.updatedAt || 0;
  return out;
}
const feelEmpty = f => f.sym.has === null && !f.sym.tags.length && !f.sym.text.trim() && f.stress.level === null && !f.stress.text.trim();
const mealFilled = m => m.items.length > 0 || !!m.note.trim();
const mealDone = m => mealFilled(m) || m.skipped; // repas renseigné : mangé OU sauté
const mealEmpty = m => !mealFilled(m) && !m.time && !m.skipped && feelEmpty(m);
const isEmpty = e => SLOTS.every(s => mealEmpty(e.meals[s.k])) && feelEmpty(e.extra);
const symOf = f => f.sym.has === true || f.sym.tags.length > 0;

/* Emoji pour reconnaître un aliment d'un coup d'œil */
const EMO = [
  ['cafe|expresso|espresso|capuccino', '☕'], ['the |the$|tisane|infusion', '🍵'], ['croissant|viennoiserie|pain au chocolat|brioche', '🥐'],
  ['tartine|pain|baguette|toast', '🍞'], ['beurre', '🧈'], ['confiture|miel', '🍯'], ['cereale|muesli|granola|porridge|avoine|soupe|veloute', '🥣'],
  ['lait|yaourt|yogourt|skyr|fromage blanc', '🥛'], ['fromage|comte|camembert|emmental|mozza', '🧀'], ['jus', '🧃'], ['eau', '💧'],
  ['oeuf|omelette', '🥚'], ['poulet|dinde|volaille', '🍗'], ['steak|boeuf|viande|veau|agneau|porc|cote', '🥩'], ['jambon|bacon|lardon|saucisse|merguez', '🥓'],
  ['poisson|saumon|thon|cabillaud|sardine|crevette', '🐟'], ['sushi|maki', '🍣'], ['riz', '🍚'], ['pate|spaghetti|lasagne|tagliatelle|nouille|ramen', '🍝'],
  ['pizza', '🍕'], ['burger|hamburger', '🍔'], ['frite', '🍟'], ['kebab|tacos|wrap|burrito', '🌯'], ['sandwich|panini', '🥪'],
  ['salade|taboule', '🥗'], ['legume|brocoli|haricot vert|courgette|epinard', '🥦'], ['carotte', '🥕'], ['tomate', '🍅'], ['pomme de terre|puree|gratin|patate', '🥔'],
  ['lentille|pois chiche|haricot|feve', '🫘'], ['avocat', '🥑'], ['banane', '🍌'], ['pomme|compote', '🍎'], ['orange|clementine|mandarine', '🍊'],
  ['fraise|framboise|fruits rouges', '🍓'], ['raisin', '🍇'], ['fruit', '🍐'], ['chocolat|nutella', '🍫'], ['biscuit|cookie|gateau sec', '🍪'],
  ['gateau|tarte|patisserie|dessert', '🍰'], ['glace', '🍨'], ['amande|noix|noisette|cacahuete', '🥜'], ['soda|coca|limonade', '🥤'],
  ['biere', '🍺'], ['vin', '🍷'], ['couscous|semoule|quinoa|boulgour', '🍲'], ['bonbon|sucrerie', '🍬'],
];
const EMO_RX = EMO.map(([k, e]) => [new RegExp('(^|\\b)(' + k + ')'), e]);
const emoji = label => { const k = normKey(label); for (const [rx, e] of EMO_RX) if (rx.test(k)) return e; return '🍽️'; };

/* =========================================================
   4. Ce que l'appli apprend de vos habitudes
   ========================================================= */
let FOODS = new Map();   // aliment -> { label, total, slot:{matin:n…}, last }
let COMBOS = {};          // moment -> Map(signature -> { items, n, last })
let TAGS = new Map();     // symptôme -> { label, n }
let RISK = new Map();     // aliment -> { eaten, withSym, rate } (aliments « à surveiller »)
let YESTERDAY = null;     // la veille de la date affichée

function learn(days) {
  FOODS = new Map(); COMBOS = Object.fromEntries(SLOTS.map(s => [s.k, new Map()])); TAGS = new Map();
  for (const d of days) {
    for (const s of SLOTS) {
      const m = d.meals[s.k];
      for (const it of m.items) {
        const k = normKey(it), f = FOODS.get(k) || { label: it, total: 0, slot: {}, last: '' };
        f.total++; f.slot[s.k] = (f.slot[s.k] || 0) + 1;
        if (d.date >= f.last) { f.last = d.date; f.label = it; }
        FOODS.set(k, f);
      }
      if (m.items.length >= 2) {
        const sig = m.items.map(normKey).sort().join('|'), c = COMBOS[s.k].get(sig) || { items: m.items, n: 0, last: '' };
        c.n++; if (d.date >= c.last) { c.last = d.date; c.items = m.items; }
        COMBOS[s.k].set(sig, c);
      }
    }
    for (const f of [...SLOTS.map(s => d.meals[s.k]), d.extra]) for (const t of f.sym.tags) {
      const k = normKey(t), o = TAGS.get(k) || { label: t, n: 0 }; o.n++; TAGS.set(k, o);
    }
  }
  RISK = new Map(insights(days).foods.filter(f => f.eaten >= 3 && f.rate >= 0.6).map(f => [normKey(f.label), f]));
}

function suggestions(slot, meal, q) {
  const have = new Set(meal.items.map(normKey)), nq = q ? normKey(q) : '';
  const list = [...FOODS.entries()].filter(([k]) => !have.has(k) && (!nq || k.includes(nq)))
    .map(([k, f]) => ({ k, label: f.label, n: f.slot[slot] || 0, total: f.total, last: f.last }))
    .sort((a, b) => (b.n * 3 + b.total) - (a.n * 3 + a.total) || b.last.localeCompare(a.last));
  for (const s of STARTERS[slot]) {
    const k = normKey(s);
    if (list.length >= 24) break;
    if (!have.has(k) && !FOODS.has(k) && (!nq || k.includes(nq))) list.push({ k, label: s, n: 0, total: 0, starter: true });
  }
  return list.slice(0, 24);
}
function combos(slot, meal) {
  const have = new Set(meal.items.map(normKey)), out = [], seen = new Set();
  const y = YESTERDAY && YESTERDAY.meals[slot].items;
  if (y && y.length && !y.every(i => have.has(normKey(i)))) { out.push({ title: 'Comme hier', items: y }); seen.add(y.map(normKey).sort().join('|')); }
  [...COMBOS[slot].entries()].filter(([sig, c]) => c.n >= 2 && !seen.has(sig) && !c.items.every(i => have.has(normKey(i))))
    .sort((a, b) => b[1].n - a[1].n).slice(0, 3)
    .forEach(([, c]) => out.push({ title: `Habituel · ${c.n} fois`, items: c.items }));
  return out;
}

/* =========================================================
   5. Pistes : quels aliments reviennent avant des symptômes ?
   ========================================================= */
function insights(days) {
  const foods = new Map(), slotStat = Object.fromEntries(SLOTS.map(s => [s.k, { n: 0, sym: 0 }]));
  const tags = new Map(); let hi = { n: 0, sym: 0 }, lo = { n: 0, sym: 0 }, answered = 0;
  for (const d of days) for (const s of SLOTS) {
    const m = d.meals[s.k];
    for (const t of m.sym.tags) { const k = normKey(t), o = tags.get(k) || { label: t, n: 0 }; o.n++; tags.set(k, o); }
    if (m.sym.has === null && !m.sym.tags.length) continue; // ressenti non renseigné : on ne compte pas
    if (!m.items.length) continue;
    answered++;
    const sym = symOf(m);
    slotStat[s.k].n++; if (sym) slotStat[s.k].sym++;
    if (m.stress.level !== null) { const g = m.stress.level >= 3 ? hi : lo; g.n++; if (sym) g.sym++; }
    for (const it of m.items) {
      const k = normKey(it), f = foods.get(k) || { label: it, eaten: 0, withSym: 0 };
      f.eaten++; if (sym) f.withSym++; foods.set(k, f);
    }
  }
  const skipped = { n: 0, bySlot: SLOTS.map(s => ({ label: s.label, n: 0 })), reasons: new Map() };
  for (const d of days) SLOTS.forEach((s, i) => { const m = d.meals[s.k]; if (!m.skipped) return; skipped.n++; skipped.bySlot[i].n++; if (m.skipReason) skipped.reasons.set(m.skipReason, (skipped.reasons.get(m.skipReason) || 0) + 1); });
  skipped.reasons = [...skipped.reasons.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
  for (const d of days) for (const t of d.extra.sym.tags) { const k = normKey(t), o = tags.get(k) || { label: t, n: 0 }; o.n++; tags.set(k, o); }
  const list = [...foods.values()].map(f => ({ ...f, rate: f.withSym / f.eaten }));
  return {
    answered,
    foods: list.filter(f => f.withSym > 0).sort((a, b) => b.rate - a.rate || b.eaten - a.eaten),
    safe: list.filter(f => f.withSym === 0 && f.eaten >= 3).sort((a, b) => b.eaten - a.eaten),
    tags: [...tags.values()].sort((a, b) => b.n - a.n),
    slots: SLOTS.map(s => ({ label: s.label, ...slotStat[s.k] })),
    hi, lo, skipped,
  };
}

/* =========================================================
   6. Petits utilitaires d'interface et de motion
   ========================================================= */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const buzz = (ms = 8) => { try { navigator.vibrate && navigator.vibrate(ms); } catch { /* pas de vibreur */ } };
let toastT;
function toast(msg, warn, action) {
  const t = $('#toast'); t.textContent = msg;
  if (action) { const b = el('button', 'toast__act', esc(action.label)); b.addEventListener('click', () => { action.fn(); t.classList.remove('is-on'); buzz(); }); t.appendChild(b); }
  t.classList.toggle('is-warn', !!warn); t.classList.toggle('has-act', !!action); t.classList.add('is-on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('is-on'), warn || action ? 4500 : 2600);
}
function setStatus(kind, txt) { const s = $('#saveStatus'); s.className = 'status ' + (kind ? 'is-' + kind : ''); s.textContent = txt; }
function replay(node, cls) { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); }
// Fait « voler » un emoji d'une carte jusqu'à l'assiette (Web Animations API)
function fly(fromEl, toEl, emo) {
  if (REDUCED || !fromEl || !toEl) return;
  const a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
  const f = el('span', 'flyer', emo); document.body.appendChild(f);
  const x0 = a.left + a.width / 2 - 14, y0 = a.top + a.height / 2 - 16, x1 = b.left + b.width / 2 - 14, y1 = b.top + b.height / 2 - 16;
  f.animate([
    { transform: `translate(${x0}px,${y0}px) scale(1)`, opacity: 1 },
    { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 60}px) scale(1.3)`, opacity: 1, offset: .5 },
    { transform: `translate(${x1}px,${y1}px) scale(.5)`, opacity: 0 },
  ], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = () => f.remove();
}

/* =========================================================
   7. Composant « Ressenti » (réutilisé pour chaque repas + hors repas)
   ========================================================= */
function buildFeel(root, get, label, onChange) {
  root.innerHTML = `
    <p class="lbl">${label}</p>
    <div class="seg" role="radiogroup" aria-label="Symptômes">
      <button role="radio" aria-checked="false" data-sym="false">Aucun symptôme</button>
      <button role="radio" aria-checked="false" data-sym="true">Symptômes</button>
    </div>
    <div class="collapse c-sym"><div><div class="tags"></div>
      <textarea rows="2" class="t-sym" placeholder="Précisions : quand, combien de temps, intensité…"></textarea></div></div>
    <p class="lbl">Stress / contrariété</p>
    <div class="scale" role="radiogroup" aria-label="Niveau de stress de 0 à 5">
      ${STRESS_LABELS.map((l, i) => `<button role="radio" aria-checked="false" data-lvl="${i}" class="l${i}"><b>${i}</b><small>${l}</small></button>`).join('')}
    </div>
    <div class="collapse c-stress"><div><textarea rows="2" class="t-stress note-in" placeholder="Que s'est-il passé ?"></textarea></div></div>`;
  const tagsBox = root.querySelector('.tags'), tSym = root.querySelector('.t-sym'), tStress = root.querySelector('.t-stress');

  function renderTags() {
    const f = get(), sel = new Set(f.sym.tags.map(normKey));
    const all = dedupe([...SYM_PRESETS, ...[...TAGS.values()].sort((a, b) => b.n - a.n).map(t => t.label), ...f.sym.tags]);
    tagsBox.innerHTML = all.map(t => `<button class="tag" aria-pressed="${sel.has(normKey(t))}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')
      + '<input class="tag-input" type="text" placeholder="+ Autre" enterkeyhint="done" aria-label="Autre symptôme">';
  }
  function update() {
    const f = get();
    root.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-checked', String(f.sym.has !== null && String(f.sym.has) === b.dataset.sym)));
    root.querySelector('.c-sym').classList.toggle('is-open', f.sym.has === true);
    root.querySelectorAll('.scale button').forEach(b => b.setAttribute('aria-checked', String(f.stress.level === +b.dataset.lvl)));
    root.querySelector('.c-stress').classList.toggle('is-open', f.stress.level !== null && f.stress.level > 0 || !!f.stress.text.trim());
    if (document.activeElement !== tSym) tSym.value = f.sym.text;
    if (document.activeElement !== tStress) tStress.value = f.stress.text;
    renderTags();
  }
  root.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
    const f = get(), v = b.dataset.sym === 'true';
    f.sym.has = f.sym.has === v ? null : v;
    if (f.sym.has === false) f.sym.tags = [];
    buzz(); update(); onChange();
  }));
  tagsBox.addEventListener('click', e => {
    const b = e.target.closest('.tag'); if (!b) return;
    const f = get(), k = normKey(b.dataset.tag);
    if (f.sym.tags.some(t => normKey(t) === k)) f.sym.tags = f.sym.tags.filter(t => normKey(t) !== k);
    else { f.sym.tags.push(b.dataset.tag); f.sym.has = true; }
    buzz(); update(); onChange();
  });
  tagsBox.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.classList.contains('tag-input')) return;
    const v = cleanLabel(e.target.value); if (!v) return;
    const f = get(); if (!f.sym.tags.some(t => normKey(t) === normKey(v))) f.sym.tags.push(v);
    f.sym.has = true; buzz(); update(); onChange();
    tagsBox.querySelector('.tag-input').focus();
  });
  tSym.addEventListener('input', () => { const f = get(); f.sym.text = tSym.value; if (tSym.value.trim() && f.sym.has === null) { f.sym.has = true; update(); } onChange(); });
  root.querySelectorAll('.scale button').forEach(b => b.addEventListener('click', () => {
    const f = get(), v = +b.dataset.lvl; f.stress.level = f.stress.level === v ? null : v; buzz(); update(); onChange();
  }));
  tStress.addEventListener('input', () => { get().stress.text = tStress.value; onChange(); });
  return { update };
}

/* =========================================================
   8. Vue « Journal »
   ========================================================= */
let cur = today();      // date affichée
let entry = blank(cur); // données en cours d'édition
let saveT = null;
let TIP_DONE = true;
let openSlot = null;    // repas déplié
const mealUI = {};      // composants par moment
let extraUI;
let DAYMAP = new Map(); // jours enregistrés, pour le bandeau semaine

const FOODS_PREVIEW = 9; // cartes visibles avant « Voir plus »
const pendingFeel = m => mealFilled(m) && m.sym.has === null && !m.sym.tags.length;

function buildMeal(slot) {
  const s = SLOTS.find(x => x.k === slot);
  const card = el('article', 'card meal');
  card.dataset.slot = slot;
  card.innerHTML = `
    <button class="meal__head" aria-expanded="false" aria-controls="body-${slot}">
      <span class="pict pict--${s.pict}" aria-hidden="true">${PICTS[s.pict]}</span>
      <span class="meal__titles"><span class="meal__title">${s.label}</span><span class="meal__sum"></span><span class="meal__badges"></span></span>
      <span class="meal__check" aria-hidden="true">${ICON_CHECK}</span>
      ${ICON_CHEV}
    </button>
    <div class="collapse" id="body-${slot}"><div><div class="meal__inner">
      <div class="mealtop">
        <label class="timewrap">à <input type="time" class="time" aria-label="Heure du repas"></label>
        <button class="skipbtn" aria-pressed="false"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/></svg>Je n'ai pas mangé</button>
      </div>
      <div class="collapse c-skip"><div><div class="skipzone"><b>Repas sauté</b><p>Pour quelle raison ? (facultatif)</p>
        <div class="reasons">${SKIP_REASONS.map(r => `<button class="tag" data-r="${r}" aria-pressed="false">${r}</button>`).join('')}</div></div></div></div>
      <div class="collapse c-food is-open"><div>
      <p class="lbl">Dans mon assiette</p>
      <ul class="plate" aria-live="polite"></ul>
      <div class="adder"><input type="text" class="q" placeholder="Rechercher ou ajouter un aliment…" enterkeyhint="done" autocomplete="off" aria-label="Rechercher ou ajouter un aliment"><button class="addbtn" aria-label="Ajouter">${ICON_PLUS}</button></div>
      <div class="combos-wrap"><p class="lbl">Repas entier en 1 geste</p><div class="combos"></div></div>
      <p class="lbl foods-lbl">Vos habituels</p>
      <div class="foods"></div>
      <button class="linkbtn more" hidden></button>
      <button class="linkbtn addnote">+ Ajouter une précision (quantité, marque…)</button>
      <div class="collapse c-note"><div><textarea rows="2" class="note-in m-note" placeholder="Précisions (quantités, marque, fait maison…)"></textarea></div></div>
      </div></div>
      <div class="feel"></div>
      <button class="btn btn--primary done">${ICON_CHECK}<span>Valider ce repas</span></button>
    </div></div></div>`;
  const $c = s => card.querySelector(s);
  const head = $c('.meal__head'), body = $c('.collapse'), plate = $c('.plate'), q = $c('.q'), foods = $c('.foods'), more = $c('.more'),
    cmb = $c('.combos'), note = $c('.m-note'), noteBox = $c('.c-note'), addNote = $c('.addnote'), time = $c('.time');
  const meal = () => entry.meals[slot];
  let showAll = false;

  function add(label, fromEl) {
    const v = cleanLabel(label); if (!v) return;
    const m = meal();
    if (m.items.some(i => normKey(i) === normKey(v))) { toast(`${v} est déjà dans ce repas`); return; }
    if (m.skipped) { m.skipped = false; m.skipReason = ''; renderSkip(); }
    m.items.push(v);
    if (!m.time && cur === today()) { m.time = nowHM(); time.value = m.time; } // heure auto : on peut la corriger
    buzz();
    renderPlate(normKey(v));
    fly(fromEl, plate.lastElementChild, emoji(v));
    renderSuggest(); renderCombos(); refreshHead(); scheduleSave();
    const r = RISK.get(normKey(v));
    if (r) toast(`À surveiller : ${v} a été suivi de symptômes ${r.withSym} fois sur ${r.eaten}.`, true);
  }
  function remove(k) {
    const m = meal(), idx = m.items.findIndex(i => normKey(i) === k); if (idx < 0) return;
    const label = m.items[idx], day = entry.date, li = plate.querySelector(`[data-k="${CSS.escape(k)}"]`);
    m.items.splice(idx, 1);
    buzz(); scheduleSave(); refreshHead(); renderSuggest(); renderCombos();
    if (li && !REDUCED) li.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.3)', opacity: 0 }], { duration: 180, easing: 'ease-in' }).onfinish = () => renderPlate();
    else renderPlate();
    // Filet de sécurité : on peut annuler
    toast(`${label} retiré`, false, { label: 'Annuler', fn: () => {
      if (entry.date !== day) return;
      const mm = meal(); if (mm.items.some(i => normKey(i) === k)) return;
      mm.items.splice(Math.min(idx, mm.items.length), 0, label);
      renderPlate(k); renderSuggest(); renderCombos(); refreshHead(); scheduleSave();
    } });
  }
  function renderPlate(fresh) {
    const m = meal();
    plate.innerHTML = m.items.length ? m.items.map(i => {
      const k = normKey(i);
      return `<li data-k="${esc(k)}" class="${RISK.has(k) ? 'is-risk' : ''}" style="${k === fresh ? '' : 'animation:none'}">${emoji(i)} ${esc(i)}<button class="x" aria-label="Retirer ${esc(i)}">${ICON_X}</button></li>`;
    }).join('') : '<li class="plate__empty">Touchez un aliment ci-dessous ou tapez-le.</li>';
  }
  function renderSuggest() {
    const typing = !!q.value.trim(), typed = cleanLabel(q.value);
    const list = suggestions(slot, meal(), q.value.trim());
    const exact = typed && list.some(f => normKey(f.label) === normKey(typed));
    const shown = typing || showAll ? list : list.slice(0, FOODS_PREVIEW);
    foods.innerHTML = (typed && !exact ? `<button class="pill pill--new" data-label="${esc(typed)}"><span class="e">${ICON_PLUS}</span>Ajouter « ${esc(typed)} »</button>` : '')
      + shown.map((f, i) => {
        const r = RISK.get(f.k);
        return `<button class="pill ${r ? 'is-risk' : ''}" data-label="${esc(f.label)}" style="--i:${i}"><span class="e">${emoji(f.label)}</span>${esc(f.label)}${f.total ? `<small>${f.total}</small>` : ''}${r ? '<i class="pill__risk" title="À surveiller">!</i>' : ''}</button>`;
      }).join('')
      + (typing && !list.length && !typed ? '' : '');
    $c('.foods-lbl').textContent = typing ? 'Résultats' : (FOODS.size ? 'Vos habituels' : 'Suggestions');
    more.hidden = typing || list.length <= FOODS_PREVIEW;
    more.textContent = showAll ? 'Voir moins' : `Voir plus (${list.length - FOODS_PREVIEW})`;
    $c('.combos-wrap').classList.toggle('is-hidden', typing);
  }
  function renderCombos() {
    const list = combos(slot, meal());
    $c('.combos-wrap').hidden = !list.length;
    cmb.innerHTML = list.map((c, i) => `<button class="combo" data-i="${i}"><b>${esc(c.title)}</b><span>${c.items.map(x => emoji(x) + ' ' + esc(x)).join(' · ')}</span></button>`).join('');
    cmb.querySelectorAll('.combo').forEach(b => b.addEventListener('click', () => {
      const c = list[+b.dataset.i], have = new Set(meal().items.map(normKey));
      c.items.filter(i => !have.has(normKey(i))).forEach((i, n) => setTimeout(() => add(i, b), n * 90));
    }));
  }
  function refreshHead() {
    const m = meal(), sum = $c('.meal__sum');
    sum.textContent = m.skipped ? 'Pas mangé' + (m.skipReason ? ' · ' + m.skipReason : '')
      : m.items.length ? m.items.join(' · ') : (m.note.trim() || 'Touchez pour remplir');
    sum.classList.toggle('is-empty', !mealDone(m));
    const b = [];
    if (symOf(m)) b.push(`<span class="badge badge--sym">${m.sym.tags.length ? esc(m.sym.tags.slice(0, 2).join(', ')) + (m.sym.tags.length > 2 ? '…' : '') : 'Symptômes'}</span>`);
    else if (m.sym.has === false) b.push('<span class="badge badge--ok">Aucun symptôme</span>');
    else if (pendingFeel(m)) b.push('<span class="badge badge--ask">Ressenti ?</span>');
    if (m.stress.level !== null) b.push(`<span class="badge badge--s">Stress ${m.stress.level}/5</span>`);
    if (m.skipped) b.unshift('<span class="badge badge--skip">Repas sauté</span>');
    $c('.meal__badges').innerHTML = b.join('');
    card.classList.toggle('is-filled', mealFilled(m) && !pendingFeel(m));
    card.classList.toggle('is-skipped', m.skipped);
    refreshProgress();
  }
  function setOpen(open) {
    card.classList.toggle('is-open', open); body.classList.toggle('is-open', open);
    head.setAttribute('aria-expanded', String(open));
  }

  function renderSkip() {
    const m = meal();
    $c('.skipbtn').setAttribute('aria-pressed', String(m.skipped));
    $c('.c-skip').classList.toggle('is-open', m.skipped);
    $c('.c-food').classList.toggle('is-open', !m.skipped);
    card.querySelectorAll('.reasons .tag').forEach(b => b.setAttribute('aria-pressed', String(m.skipReason === b.dataset.r)));
  }
  $c('.skipbtn').addEventListener('click', () => {
    const m = meal(), day = entry.date;
    if (m.skipped) { m.skipped = false; m.skipReason = ''; }
    else {
      const prevItems = m.items.slice();
      m.skipped = true; m.items = [];
      if (cur === today() && !m.time) { m.time = nowHM(); time.value = m.time; }
      if (prevItems.length) toast('Repas marqué comme sauté', false, { label: 'Annuler', fn: () => {
        if (entry.date !== day) return; const mm = meal(); mm.skipped = false; mm.skipReason = ''; mm.items = prevItems; update(); scheduleSave();
      } });
    }
    buzz(12); renderSkip(); renderPlate(); renderSuggest(); renderCombos(); refreshHead(); scheduleSave();
  });
  card.querySelector('.reasons').addEventListener('click', e => {
    const b = e.target.closest('.tag'); if (!b) return;
    const m = meal(); m.skipReason = m.skipReason === b.dataset.r ? '' : b.dataset.r;
    buzz(); renderSkip(); refreshHead(); scheduleSave();
  });
  head.addEventListener('click', () => { openMeal(openSlot === slot ? null : slot); buzz(5); });
  plate.addEventListener('click', e => { const x = e.target.closest('.x'); if (x) remove(x.parentElement.dataset.k); });
  foods.addEventListener('click', e => {
    const b = e.target.closest('.pill'); if (!b) return;
    add(b.dataset.label, b); if (q.value) { q.value = ''; } renderSuggest();
  });
  more.addEventListener('click', () => { showAll = !showAll; renderSuggest(); });
  const submit = () => { const v = q.value.trim(); if (v) { splitItems(v).forEach(i => add(i, q)); q.value = ''; renderSuggest(); } };
  q.addEventListener('input', renderSuggest);
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  // Le clavier mobile cache le bas de l'écran : on remonte le champ en haut
  q.addEventListener('focus', () => setTimeout(() => q.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' }), 300));
  $c('.addbtn').addEventListener('click', submit);
  addNote.addEventListener('click', () => { noteBox.classList.add('is-open'); addNote.hidden = true; setTimeout(() => note.focus(), 200); });
  note.addEventListener('input', () => { meal().note = note.value; refreshHead(); scheduleSave(); });
  time.addEventListener('input', () => { meal().time = time.value; scheduleSave(); });
  const feel = buildFeel($c('.feel'), meal, 'Ressenti après ce repas', () => { refreshHead(); scheduleSave(); });
  $c('.done').addEventListener('click', () => {
    const m = meal();
    if (pendingFeel(m)) {
      const seg = $c('.feel .seg');
      seg.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' });
      replay(seg, 'attn'); buzz(30);
      toast('Un symptôme ? Touchez « Aucun symptôme » si tout va bien.');
      return;
    }
    const i = SLOTS.findIndex(x => x.k === slot);
    const next = SLOTS.slice(i + 1).find(x => !mealDone(entry.meals[x.k]));
    buzz(12); openMeal(next ? next.k : null, true);
    if (!next) toast(mealDone(m) ? 'Repas enregistré ✓' : 'Repas fermé');
  });

  function update() {
    const m = meal();
    showAll = false;
    renderPlate(); renderSuggest(); renderCombos();
    if (document.activeElement !== note) note.value = m.note;
    const hasNote = !!m.note.trim();
    noteBox.classList.toggle('is-open', hasNote); addNote.hidden = hasNote;
    time.value = m.time;
    renderSkip(); feel.update(); refreshHead();
  }
  return { el: card, update, setOpen };
}

// Ouvre un seul repas à la fois et l'amène en haut de l'écran
function openMeal(k, fromDone) {
  const prev = openSlot;
  openSlot = k;
  for (const s of SLOTS) mealUI[s.k].setOpen(s.k === k);
  const target = k ? mealUI[k].el : (fromDone && prev ? mealUI[prev].el : null);
  if (target) setTimeout(() => target.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' }), k ? 140 : 60);
}

async function loadDay(date, dir) {
  await flushSave();
  const t = today();
  const prev = cur; cur = date;
  const [e, y, days] = await Promise.all([getDay(date), getDay(addDays(date, -1)), allDays()]);
  entry = e || blank(date);
  YESTERDAY = y;
  DAYMAP = new Map(days.map(d => [d.date, d]));
  learn(days.filter(d => d.date !== date));
  // repas déplié par défaut : celui de l'heure actuelle (aujourd'hui) ou le premier vide
  if (prev !== date || openSlot === null) {
    const h = new Date().getHours() + new Date().getMinutes() / 60;
    openSlot = date === t ? [...SLOTS].reverse().find(s => h >= s.from).k : (SLOTS.find(s => !mealDone(entry.meals[s.k])) || SLOTS[0]).k;
  }
  render();
  if (dir) replay($('#journalWrap'), dir > 0 ? 'in-right' : 'in-left');
}

function render() {
  const t = today();
  $('#dayLabel').textContent = fmtDayMonth(cur);
  $('#dayKicker').textContent = cur === t ? "Aujourd'hui" : cur === addDays(t, -1) ? 'Hier' : parse(cur).getFullYear();
  $('#datePick').value = cur; $('#datePick').max = t;
  $('#nextDay').disabled = cur >= t;
  $('#goToday').hidden = cur === t;
  for (const s of SLOTS) { mealUI[s.k].update(); mealUI[s.k].setOpen(openSlot === s.k); }
  $('#tip').hidden = !!TIP_DONE;
  extraUI.update();
  refreshProgress();
  setStatus(entry.updatedAt ? 'ok' : '', entry.updatedAt ? 'Enregistré' : '');
}

function refreshProgress() {
  const n = SLOTS.filter(s => mealDone(entry.meals[s.k])).length;
  const pend = SLOTS.filter(s => pendingFeel(entry.meals[s.k])).length;
  $('#ringFg').style.strokeDashoffset = 119.4 * (1 - n / 4);
  $('#ringTxt').textContent = `${n}/4`;
  $('#heroTitle').textContent = n === 4 && !pend ? 'Journée complète' : pend ? 'Un ressenti à compléter' : n ? 'Continuez comme ça' : (cur === today() ? 'Commencez votre journée' : 'Rien de noté ce jour-là');
  const nsym = SLOTS.filter(s => symOf(entry.meals[s.k])).length + (symOf(entry.extra) ? 1 : 0);
  $('#progressTxt').textContent = n === 4 && !pend ? 'Journée complète ✓'
    : `${n} / 4 repas renseignés` + (pend ? ` · ${pend} ressenti${pend > 1 ? 's' : ''} à compléter` : nsym ? ` · ${nsym} moment${nsym > 1 ? 's' : ''} avec symptômes` : '');
  renderWeek();
}
// Bandeau semaine : un anneau par jour (repas notés) + point orange si symptômes
function renderWeek() {
  const t = today(), d0 = parse(cur), dow = (d0.getDay() + 6) % 7, mon = addDays(cur, -dow);
  $('#week').innerHTML = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(mon, i), e = d === cur ? entry : DAYMAP.get(d);
    const n = e ? SLOTS.filter(s => mealDone(e.meals[s.k])).length : 0;
    const sym = e && (SLOTS.some(s => symOf(e.meals[s.k])) || symOf(e.extra));
    return `<button class="wd ${d === cur ? 'is-cur' : ''} ${d === t ? 'is-today' : ''}" data-d="${d}" ${d > t ? 'disabled' : ''} style="--p:${n / 4}" aria-label="${fmtDayMonth(d)}, ${n} repas sur 4"${d === cur ? ' aria-current="date"' : ''}>
      <small>${'LMMJVSD'[i]}</small><span class="wd__ring"><b>${parse(d).getDate()}</b></span><i class="${sym ? 'sym' : ''}"></i></button>`;
  }).join('');
}

// Sauvegarde automatique, 400 ms après la dernière action (« debounce »)
function scheduleSave() {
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
    setStatus('ok', `Enregistré ${nowHM()}`);
  } catch (e) {
    setStatus('', 'Erreur');
    toast("Impossible d'enregistrer : " + e.message, true);
  }
}
async function flushSave() { if (saveT) { clearTimeout(saveT); await doSave(); } }

function bindJournal() {
  const box = $('#meals');
  for (const s of SLOTS) { mealUI[s.k] = buildMeal(s.k); box.appendChild(mealUI[s.k].el); }
  extraUI = buildFeel($('#extraFeel'), () => entry.extra, 'Ressenti', () => { refreshProgress(); scheduleSave(); });

  $('#week').addEventListener('click', e => { const b = e.target.closest('.wd'); if (b && !b.disabled && b.dataset.d !== cur) { buzz(5); loadDay(b.dataset.d, b.dataset.d > cur ? 1 : -1); } });
  $('#tipOk').addEventListener('click', async () => {
    TIP_DONE = true; await setMeta('tipDone', true);
    const t = $('#tip');
    if (REDUCED) t.hidden = true; else t.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 200 }).onfinish = () => { t.hidden = true; };
  });
  $('#prevDay').addEventListener('click', () => loadDay(addDays(cur, -1), -1));
  $('#nextDay').addEventListener('click', () => { if (cur < today()) loadDay(addDays(cur, 1), 1); });
  $('#goToday').addEventListener('click', () => loadDay(today(), 1));
  $('#datePick').addEventListener('change', e => { if (e.target.value) { const d = e.target.value > today() ? today() : e.target.value; loadDay(d, d > cur ? 1 : -1); } });
  $('.datebar__label').addEventListener('click', e => { try { $('#datePick').showPicker(); e.preventDefault(); } catch { /* l'input invisible prend le clic */ } });
  // Balayer à gauche / à droite pour changer de jour
  let sx = null, sy = 0;
  $('.hero').addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  $('.hero').addEventListener('touchend', e => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) dx > 0 ? $('#prevDay').click() : $('#nextDay').click();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
}

/* =========================================================
   9. Navigation par onglets (glissement selon le sens)
   ========================================================= */
const ORDER = ['journal', 'histo', 'pistes', 'export', 'settings'];
let curView = 'journal';
async function show(view, fromPop) {
  if (view === curView) return;
  await flushSave();
  const dir = ORDER.indexOf(view) > ORDER.indexOf(curView) ? 'in-right' : 'in-left';
  curView = view;
  $$('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + view));
  $$('.tab').forEach(t => { const on = t.dataset.view === view; t.classList.toggle('is-active', on); on ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current'); });
  replay($('#view-' + view), dir);
  // Bouton retour d'Android : revient au Journal au lieu de quitter l'appli
  if (!fromPop) {
    if (view === 'journal') { if (history.state && history.state.v) history.back(); }
    else if (history.state && history.state.v) history.replaceState({ v: view }, '');
    else history.pushState({ v: view }, '');
  }
  window.scrollTo(0, 0); buzz(5);
  if (view === 'histo') renderHisto();
  if (view === 'pistes') renderPistes();
  if (view === 'export') updateRangeInfo();
  if (view === 'journal') loadDay(cur);
}

/* =========================================================
   10. Vue « Historique »
   ========================================================= */
let HFILTER = 'all';
async function renderHisto() {
  const days = (await allDays()).sort((a, b) => b.date.localeCompare(a.date));
  const list = $('#histoList');
  const symDays = days.filter(d => SLOTS.some(s => symOf(d.meals[s.k])) || symOf(d.extra)).length;
  const lv = days.flatMap(d => [...SLOTS.map(s => d.meals[s.k].stress.level), d.extra.stress.level]).filter(l => l !== null);
  const avg = lv.length ? (lv.reduce((a, b) => a + b, 0) / lv.length).toFixed(1).replace('.', ',') : '–';
  $('#histoStats').innerHTML = [[days.length, 'jours remplis'], [symDays, 'avec symptômes'], [avg, 'stress moyen /5']]
    .map(([v, l], i) => `<div class="stat" style="--i:${i}"><b>${v}</b><span>${l}</span></div>`).join('');
  if (!days.length) { list.innerHTML = '<li class="empty">Aucun jour enregistré pour l\'instant.<br>Commencez par l\'onglet Journal.</li>'; return; }
  const shown = days.filter(e => HFILTER === 'all' ? true
    : HFILTER === 'sym' ? SLOTS.some(s => symOf(e.meals[s.k])) || symOf(e.extra)
    : HFILTER === 'skip' ? SLOTS.some(s => e.meals[s.k].skipped)
    : [...SLOTS.map(s => e.meals[s.k].stress.level), e.extra.stress.level].some(l => l !== null && l >= 3));
  if (!shown.length) { list.innerHTML = '<li class="empty">Aucun jour ne correspond à ce filtre.</li>'; return; }
  list.innerHTML = shown.map((e, i) => {
    const d = parse(e.date);
    const dots = SLOTS.map(s => { const m = e.meals[s.k]; return `<i class="${mealFilled(m) ? 'on' : ''} ${m.skipped ? 'skip' : ''} ${symOf(m) ? 'sym' : ''}"></i>`; }).join('');
    const sub = SLOTS.map(s => { const m = e.meals[s.k]; return m.skipped ? `${s.short} : sauté` : m.items.join(', '); }).filter(Boolean).join(' · ') || 'Aucun repas noté';
    const nsym = SLOTS.filter(s => symOf(e.meals[s.k])).length + (symOf(e.extra) ? 1 : 0);
    const answered = SLOTS.some(s => e.meals[s.k].sym.has !== null) || e.extra.sym.has !== null;
    const sym = nsym ? `<span class="badge badge--sym">${nsym} × symptômes</span>` : answered ? '<span class="badge badge--ok">Aucun symptôme</span>' : '';
    const sl = [...SLOTS.map(s => e.meals[s.k].stress.level), e.extra.stress.level].filter(l => l !== null);
    const st = sl.length ? `<span class="badge badge--s">Stress max ${Math.max(...sl)}/5</span>` : '';
    return `<li style="--i:${i}"><button class="hrow" data-date="${e.date}">
      <span class="hrow__day"><b>${d.getDate()}</b><small>${monthShort(e.date)}</small></span>
      <span class="hrow__body"><span class="hrow__title">${fmtDayMonth(e.date)}</span>
        <span class="hrow__sub">${esc(sub)}</span><span class="dots">${dots}</span></span>
      <span class="hrow__side">${sym}${st}</span></button></li>`;
  }).join('');
  list.querySelectorAll('.hrow').forEach(b => b.addEventListener('click', () => { cur = b.dataset.date; openSlot = null; show('journal'); }));
}

/* =========================================================
   11. Vue « Pistes »
   ========================================================= */
let pistesDays = 0;
const rateColor = r => r >= .75 ? '#C9191E' : r >= .5 ? '#E0802F' : r >= .25 ? '#B79A1C' : '#7DB33A';
async function renderPistes() {
  let days = await allDays();
  if (pistesDays) { const from = addDays(today(), -(pistesDays - 1)); days = days.filter(d => d.date >= from); }
  const I = insights(days), body = $('#pistesBody');
  const MIN = 5;
  if (I.answered < MIN) {
    body.innerHTML = `<div class="empty ins">Encore <b>${MIN - I.answered}</b> repas avec ressenti à noter pour voir apparaître des pistes.<br><small>Astuce : pour chaque repas, touchez « Aucun symptôme » ou « Symptômes ».</small></div>`;
    return;
  }
  const bars = (rows, fmt) => `<ul class="bars">${rows.map(r => `<li><div class="bar__top"><b>${r.icon || ''} ${esc(r.label)}</b><span>${fmt(r)}</span></div><div class="bar__track"><div class="bar__fill" data-w="${Math.round(r.w * 100)}" style="background:${r.color}"></div></div></li>`).join('')}</ul>`;
  const watch = I.foods.filter(f => f.eaten >= 2).slice(0, 8);
  const pct = (a, b) => b ? Math.round(a / b * 100) + ' %' : '–';
  let i = 0;
  const card = (title, help, inner) => `<article class="card ins" style="--i:${i++}"><h2>${title}</h2><p class="help">${help}</p>${inner}</article>`;
  body.innerHTML =
    card('Aliments à surveiller', 'Part des repas contenant cet aliment qui ont été suivis de symptômes.',
      watch.length ? bars(watch.map(f => ({ label: f.label, icon: emoji(f.label), w: f.rate, color: rateColor(f.rate), f })), r => `${r.f.withSym} fois sur ${r.f.eaten}`)
        : '<p class="help">Aucun aliment ne ressort pour l\'instant. 👍</p>')
    + (I.safe.length ? card('Plutôt bien tolérés', 'Mangés au moins 3 fois, jamais suivis de symptômes.', `<div class="okchips">${I.safe.slice(0, 12).map(f => `<span>${emoji(f.label)} ${esc(f.label)} · ${f.eaten}</span>`).join('')}</div>`) : '')
    + (I.tags.length ? card('Symptômes les plus fréquents', 'Nombre de fois où chaque symptôme a été noté.',
      bars(I.tags.slice(0, 6).map(t => ({ label: t.label, w: t.n / I.tags[0].n, color: '#C9191E', n: t.n })), r => `${r.n} fois`)) : '')
    + card('Selon le moment de la journée', 'Part des repas suivis de symptômes.',
      bars(I.slots.filter(s => s.n).map(s => ({ label: s.label, w: s.sym / s.n, color: rateColor(s.sym / s.n), s })), r => `${pct(r.s.sym, r.s.n)} (${r.s.sym}/${r.s.n})`))
    + (I.skipped.n ? card('Repas sautés', `${I.skipped.n} repas sauté${I.skipped.n > 1 ? 's' : ''} sur la période.` + (I.skipped.reasons.length ? ' Motifs : ' + I.skipped.reasons.map(r => `${esc(r.label.toLowerCase())} (${r.n})`).join(', ') + '.' : ''),
      bars(I.skipped.bySlot.filter(x => x.n).map(x => ({ label: x.label, w: x.n / I.skipped.n, color: '#8A93A3', n: x.n })), r => `${r.n} fois`)) : '')
    + (I.hi.n && I.lo.n ? card('Stress et symptômes', 'Part des repas suivis de symptômes selon le niveau de stress noté.',
      `<div class="big2"><div><b>${pct(I.hi.sym, I.hi.n)}</b><span>stress 3 à 5<br>(${I.hi.n} repas)</span></div><div><b>${pct(I.lo.sym, I.lo.n)}</b><span>stress 0 à 2<br>(${I.lo.n} repas)</span></div></div>`) : '');
  // les barres « poussent » après l'affichage
  requestAnimationFrame(() => requestAnimationFrame(() => body.querySelectorAll('.bar__fill').forEach(b => { b.style.width = Math.max(b.dataset.w, 3) + '%'; })));
}

/* =========================================================
   12. Rendu du compte rendu sur canvas (pages A4)
   ========================================================= */
const PAGE = { w: 1240, h: 1754, m: 80 };   // A4 à 150 ppp
const FONT = 'Roboto, "Segoe UI", Arial, sans-serif';
const C = { navy: '#00226C', sky: '#2AAFD3', skyBg: '#E8F6FB', line: '#D5DCE6', text: '#161616', muted: '#5B6474', red: '#C9191E', redBg: '#FDECEC', green: '#3D6B10', greenBg: '#EEF7E3', zebra: '#F7F9FC', orangeBg: '#FFF1E8' };
const STRESS_COL = ['#4E9A2E', '#7DB33A', '#B79A1C', '#E0802F', '#D2582B', '#C9191E'];

function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split(/\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = '';
    for (let w of words) {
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
  const all = (await allDays()).filter(e => e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  if (!all.length) return null;
  const patient = (await getMeta('patient')) || '', doctor = (await getMeta('doctor')) || '';
  const pages = [];
  const { w: W, h: H, m: M } = PAGE;
  const CW = W - 2 * M, LABEL_W = 230, PADX = 18, PADY = 14, LH = 30, TW = CW - LABEL_W - 2 * PADX;
  const BOTTOM = H - M - 50;
  let ctx, y;

  function newPage(first) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    ctx = cv.getContext('2d'); pages.push(cv);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.textBaseline = 'top';
    ctx.fillStyle = C.navy; ctx.fillRect(0, 0, W, first ? 150 : 90);
    ctx.fillStyle = C.sky; ctx.fillRect(0, first ? 150 : 90, W, 6);
    ctx.fillStyle = '#fff'; ctx.font = `700 ${first ? 46 : 32}px ${FONT}`;
    ctx.fillText('ResumFood', M, first ? 34 : 26);
    ctx.font = `400 ${first ? 24 : 20}px ${FONT}`; ctx.fillStyle = '#C9D4EA';
    if (first) ctx.fillText('Journal alimentaire, symptômes et stress', M, 94);
    else { ctx.textAlign = 'right'; ctx.fillText(`${fmtShort(from)} – ${fmtShort(to)}`, W - M, 34); ctx.textAlign = 'left'; }
    y = (first ? 156 : 96) + 36;
  }

  // ---------- Page 1 : en-tête + synthèse ----------
  newPage(true);
  ctx.fillStyle = C.text; ctx.font = `700 30px ${FONT}`;
  ctx.fillText('Compte rendu pour le médecin', M, y); y += 50;
  const info = [['Période', `du ${fmtLong(from)} au ${fmtLong(to)}`], patient && ['Patient', patient], doctor && ['Médecin', doctor], ['Édité le', fmtLong(today())]].filter(Boolean);
  for (const [k, v] of info) {
    ctx.font = `700 22px ${FONT}`; ctx.fillStyle = C.muted; ctx.fillText(k, M, y);
    ctx.font = `400 22px ${FONT}`; ctx.fillStyle = C.text; ctx.fillText(v, M + 150, y); y += 34;
  }
  y += 16;
  const total = Math.round((parse(to) - parse(from)) / 864e5) + 1;
  const symMoments = all.reduce((a, d) => a + SLOTS.filter(s => symOf(d.meals[s.k])).length + (symOf(d.extra) ? 1 : 0), 0);
  const lv = all.flatMap(d => [...SLOTS.map(s => d.meals[s.k].stress.level), d.extra.stress.level]).filter(l => l !== null);
  const avg = lv.length ? (lv.reduce((a, b) => a + b, 0) / lv.length).toFixed(1).replace('.', ',') : '–';
  const boxes = [[`${all.length} / ${total}`, 'jours renseignés'], [String(symMoments), 'moments avec symptômes'], [`${avg} / 5`, 'stress moyen']];
  const bw = (CW - 40) / 3;
  boxes.forEach(([v, l], i) => {
    const x = M + i * (bw + 20);
    rrect(ctx, x, y, bw, 110, 14); ctx.fillStyle = C.skyBg; ctx.fill();
    ctx.fillStyle = C.navy; ctx.font = `700 40px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(v, x + bw / 2, y + 18);
    ctx.fillStyle = C.muted; ctx.font = `400 20px ${FONT}`; ctx.fillText(l, x + bw / 2, y + 72); ctx.textAlign = 'left';
  });
  y += 140;

  // Pistes observées sur la période
  const I = insights(all), watch = I.foods.filter(f => f.eaten >= 2).slice(0, 5);
  if (watch.length || I.tags.length || I.skipped.n) {
    ctx.fillStyle = C.navy; ctx.font = `700 24px ${FONT}`; ctx.fillText('Pistes observées par le patient', M, y);
    ctx.fillStyle = C.muted; ctx.font = `400 18px ${FONT}`; ctx.fillText('(associations à interpréter avec prudence, pas des causes établies)', M + 380, y + 5);
    y += 40;
    const lines = [];
    if (watch.length) lines.push('Aliments le plus souvent suivis de symptômes : ' + watch.map(f => `${f.label} (${f.withSym}/${f.eaten})`).join(', ') + '.');
    if (I.tags.length) lines.push('Symptômes les plus fréquents : ' + I.tags.slice(0, 5).map(t => `${t.label} (${t.n})`).join(', ') + '.');
    if (I.skipped.n) lines.push(`Repas sautés : ${I.skipped.n} (` + I.skipped.bySlot.filter(x => x.n).map(x => `${x.label.toLowerCase()} ×${x.n}`).join(', ') + ').' + (I.skipped.reasons.length ? ' Motifs : ' + I.skipped.reasons.map(r => `${r.label.toLowerCase()} (${r.n})`).join(', ') + '.' : ''));
    if (I.hi.n && I.lo.n) lines.push(`Repas suivis de symptômes : ${Math.round(I.hi.sym / I.hi.n * 100)} % quand le stress est de 3 à 5, contre ${Math.round(I.lo.sym / I.lo.n * 100)} % quand il est de 0 à 2.`);
    ctx.font = `400 21px ${FONT}`; ctx.fillStyle = C.text;
    for (const l of lines) for (const [j, w] of wrap(ctx, l, CW - 30).entries()) {
      if (j === 0) { ctx.fillStyle = C.sky; ctx.fillRect(M, y + 9, 10, 10); ctx.fillStyle = C.text; }
      ctx.fillText(w, M + 24, y); y += 30;
    }
    y += 24;
  }

  // ---------- Journées ----------
  // Une ligne = un repas (ou « hors repas ») : aliments, puis pastilles de ressenti, puis précisions
  function badgesFor(f) {
    const b = [];
    if (symOf(f)) { b.push(['Symptômes', C.red, C.redBg]); for (const t of f.sym.tags) b.push([t, C.red, '#fff', true]); }
    else if (f.sym.has === false) b.push(['Aucun symptôme', C.green, C.greenBg]);
    if (f.stress.level !== null) b.push([`Stress ${f.stress.level}/5 · ${STRESS_LABELS[f.stress.level]}`, '#fff', STRESS_COL[f.stress.level]]);
    return b;
  }
  function rowsFor(e) {
    const rows = SLOTS.map(s => {
      const m = e.meals[s.k], lines = [];
      if (m.skipped) lines.push({ t: 'Repas sauté' + (m.skipReason ? ' (' + m.skipReason.toLowerCase() + ')' : ''), muted: true, b: true });
      if (m.items.length) lines.push({ t: m.items.join(', '), b: true });
      if (m.note.trim()) lines.push({ t: m.note.trim(), muted: true });
      if (!lines.length) lines.push({ t: '—', muted: true });
      const notes = [];
      if (m.sym.text.trim()) notes.push({ t: 'Symptômes : ' + m.sym.text.trim() });
      if (m.stress.text.trim()) notes.push({ t: 'Stress : ' + m.stress.text.trim() });
      return { label: s.label, time: m.time, lines, badges: badgesFor(m), notes };
    });
    if (!feelEmpty(e.extra)) {
      const notes = [];
      if (e.extra.sym.text.trim()) notes.push({ t: 'Symptômes : ' + e.extra.sym.text.trim() });
      if (e.extra.stress.text.trim()) notes.push({ t: 'Stress : ' + e.extra.stress.text.trim() });
      rows.push({ label: 'Hors repas', lines: [], badges: badgesFor(e.extra), notes });
    }
    return rows;
  }
  function layoutBadges(badges) {
    ctx.font = `700 19px ${FONT}`;
    let x = 0, row = 0; const out = [];
    for (const b of badges) {
      const w = ctx.measureText(b[0]).width + 24;
      if (x && x + w > TW) { x = 0; row++; }
      out.push({ b, x, row, w }); x += w + 8;
    }
    return { items: out, h: badges.length ? (row + 1) * 40 : 0 };
  }
  function measureRow(r) {
    ctx.font = `500 22px ${FONT}`;
    const L = r.lines.flatMap(l => wrap(ctx, l.t, TW).map(t => ({ ...l, t })));
    ctx.font = `400 20px ${FONT}`;
    const N = r.notes.flatMap(l => wrap(ctx, l.t, TW).map(t => ({ ...l, t })));
    const B = layoutBadges(r.badges);
    const content = L.length * LH + (B.h ? (L.length ? 8 : 0) + B.h : 0) + (N.length ? 4 + N.length * 28 : 0);
    return { L, N, B, h: Math.max(LH + (r.time ? 28 : 0), content) + 2 * PADY };
  }
  function drawRow(r, mr, zebra) {
    const x = M;
    if (zebra) { ctx.fillStyle = C.zebra; ctx.fillRect(x, y, CW, mr.h); }
    ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.beginPath();
    ctx.moveTo(x, y); ctx.lineTo(x, y + mr.h); ctx.moveTo(x + CW, y); ctx.lineTo(x + CW, y + mr.h);
    ctx.moveTo(x + LABEL_W, y); ctx.lineTo(x + LABEL_W, y + mr.h); ctx.moveTo(x, y + mr.h); ctx.lineTo(x + CW, y + mr.h); ctx.stroke();
    ctx.fillStyle = C.navy; ctx.font = `700 22px ${FONT}`; ctx.fillText(r.label, x + PADX, y + PADY + 2);
    if (r.time) { ctx.fillStyle = C.muted; ctx.font = `400 19px ${FONT}`; ctx.fillText(r.time.replace(':', ' h '), x + PADX, y + PADY + 32); }
    const tx0 = x + LABEL_W + PADX; let ty = y + PADY;
    for (const l of mr.L) { ctx.font = `${l.b ? 500 : 400} 22px ${FONT}`; ctx.fillStyle = l.muted ? '#8A93A3' : C.text; ctx.fillText(l.t, tx0, ty + 3); ty += LH; }
    if (mr.B.h) {
      if (mr.L.length) ty += 8;
      ctx.font = `700 19px ${FONT}`;
      for (const { b: [txt, fg, bg, outline], x: bx, row, w } of mr.B.items) {
        const yy = ty + row * 40;
        rrect(ctx, tx0 + bx, yy, w, 32, 8); ctx.fillStyle = bg; ctx.fill();
        if (outline) { ctx.strokeStyle = fg; ctx.lineWidth = 1.5; ctx.stroke(); }
        ctx.fillStyle = fg; ctx.fillText(txt, tx0 + bx + 12, yy + 6);
      }
      ty += mr.B.h;
    }
    if (mr.N.length) { ty += 4; ctx.font = `400 20px ${FONT}`; ctx.fillStyle = C.muted; for (const l of mr.N) { ctx.fillText(l.t, tx0, ty + 2); ty += 28; } }
    y += mr.h;
  }
  function dayHeader(e, cont) {
    rrect(ctx, M, y, CW, 54, [12, 12, 0, 0]); ctx.fillStyle = C.navy; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `700 24px ${FONT}`;
    ctx.fillText(cap(fmtLong(e.date)) + (cont ? ' (suite)' : ''), M + PADX, y + 14);
    y += 54;
  }

  for (const e of all) {
    const rows = rowsFor(e), ms = rows.map(measureRow);
    const blockH = 54 + ms.reduce((a, m) => a + m.h, 0), fresh = 96 + 36;
    if (y + blockH > BOTTOM && (blockH <= BOTTOM - fresh || y + 54 + ms[0].h > BOTTOM)) newPage(false);
    dayHeader(e, false);
    rows.forEach((r, i) => { if (y + ms[i].h > BOTTOM) { newPage(false); dayHeader(e, true); } drawRow(r, ms[i], i % 2 === 1); });
    y += 28;
  }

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
   13. Fabrication d'un vrai fichier PDF à partir des pages JPEG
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
   14. Vue « Export »
   ========================================================= */
let files = [];
function setPreset(days) {
  $$('#presets .chip').forEach(c => c.classList.toggle('is-on', +c.dataset.days === days));
  if (days > 0) { $('#to').value = today(); $('#from').value = addDays(today(), -(days - 1)); }
  updateRangeInfo();
}
async function updateRangeInfo() {
  const f = $('#from').value, t = $('#to').value;
  if (!f || !t) return;
  if (f > t) { $('#rangeInfo').textContent = 'La date de début doit précéder la date de fin.'; return; }
  const n = (await allDays()).filter(e => e.date >= f && e.date <= t).length;
  $('#rangeInfo').textContent = n ? `${n} jour${n > 1 ? 's' : ''} renseigné${n > 1 ? 's' : ''} sur cette période.` : 'Aucun jour renseigné sur cette période.';
}
async function generate(kind) {
  const f = $('#from').value, t = $('#to').value;
  if (!f || !t || f > t) { toast('Vérifiez la période.'); return; }
  const btns = [$('#mkPdf'), $('#mkJpg')], me = kind === 'pdf' ? btns[0] : btns[1];
  btns.forEach(b => b.disabled = true); me.classList.add('is-loading');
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
    const th = $('#thumbs'); th.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src)); th.innerHTML = '';
    jpgs.forEach((b, i) => { const im = new Image(); im.src = URL.createObjectURL(b); im.alt = `Aperçu page ${i + 1}`; im.style.animationDelay = i * 80 + 'ms'; th.appendChild(im); });
    $('#resultTitle').textContent = kind === 'pdf' ? 'PDF prêt' : (files.length > 1 ? `${files.length} images JPG prêtes` : 'Image JPG prête');
    $('#resultSub').textContent = `${pages.length} page${pages.length > 1 ? 's' : ''} · ${fmtShort(f)} au ${fmtShort(t)}`;
    $('#doShare').hidden = !(navigator.canShare && navigator.canShare({ files }));
    $('#result').hidden = false; replay($('#result'), 'in-fade');
    $('#result').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    buzz(15);
  } catch (e) {
    toast('Erreur pendant la génération : ' + e.message, true);
  } finally { btns.forEach(b => b.disabled = false); me.classList.remove('is-loading'); }
}
function download(file) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function bindExport() {
  $$('#presets .chip').forEach(c => c.addEventListener('click', () => setPreset(+c.dataset.days)));
  ['#from', '#to'].forEach(s => $(s).addEventListener('change', () => { $$('#presets .chip').forEach(c => c.classList.toggle('is-on', c.dataset.days === '0')); updateRangeInfo(); }));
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
  $$('#pistesRange .chip').forEach(c => c.addEventListener('click', () => {
    pistesDays = +c.dataset.days; $$('#pistesRange .chip').forEach(x => x.classList.toggle('is-on', x === c)); renderPistes();
  }));
  setPreset(7);
}

/* =========================================================
   15. Vue « Réglages »
   ========================================================= */
async function bindSettings() {
  $('#patientName').value = (await getMeta('patient')) || '';
  $('#doctorName').value = (await getMeta('doctor')) || '';
  $('#patientName').addEventListener('change', e => setMeta('patient', e.target.value.trim()));
  $('#doctorName').addEventListener('change', e => setMeta('doctor', e.target.value.trim()));

  if (navigator.storage && navigator.storage.persist) {
    const ok = (await navigator.storage.persisted()) || (await navigator.storage.persist());
    $('#persistInfo').textContent = ok ? '✓ Stockage protégé : Chrome ne supprimera pas ces données de lui-même.' : 'Astuce : installez l\'appli sur l\'écran d\'accueil pour mieux protéger les données.';
  }
  $('#backup').addEventListener('click', async () => {
    await flushSave();
    const data = { app: 'ResumFood', version: 3, exportedAt: new Date().toISOString(),
      patient: (await getMeta('patient')) || '', doctor: (await getMeta('doctor')) || '', days: await allDays() };
    download(new File([JSON.stringify(data, null, 2)], `ResumFood_sauvegarde_${today()}.json`, { type: 'application/json' }));
    await setMeta('lastBackup', Date.now()); refreshBackupInfo();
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
        const clean = normalize(d); if (isEmpty(clean)) continue;
        const ex = await getRaw(d.date);
        if (!ex || clean.updatedAt >= (+ex.updatedAt || 0)) { await putDay(clean); n++; } // la version la plus récente gagne
      }
      if (data.patient && !(await getMeta('patient'))) { await setMeta('patient', data.patient); $('#patientName').value = data.patient; }
      if (data.doctor && !(await getMeta('doctor'))) { await setMeta('doctor', data.doctor); $('#doctorName').value = data.doctor; }
      toast(`${n} jour${n > 1 ? 's' : ''} restauré${n > 1 ? 's' : ''}`);
    } catch (err) { toast('Restauration impossible : ' + err.message, true); }
  });
  $('#wipe').addEventListener('click', async () => {
    if (!confirm('Effacer définitivement tout le journal de ce téléphone ?')) return;
    if (!confirm('Dernière vérification : avez-vous fait une sauvegarde ? Cette action est irréversible.')) return;
    clearTimeout(saveT); saveT = null;
    await tx(STORE, 'readwrite', s => s.clear());
    entry = blank(cur); await loadDay(cur);
    toast('Toutes les données ont été effacées');
  });
}

// Rappel de sauvegarde : jamais faite, ou plus de 14 jours
async function refreshBackupInfo() {
  const last = await getMeta('lastBackup'), n = (await allRaw()).length;
  const days = last ? Math.floor((Date.now() - last) / 864e5) : null;
  $('#lastBackup').textContent = last ? `Dernière sauvegarde : ${days === 0 ? "aujourd'hui" : days === 1 ? 'hier' : `il y a ${days} jours`}.` : 'Aucune sauvegarde pour l\'instant.';
  const show = n >= 3 && (days === null || days >= 14);
  $('#backupBanner').hidden = !show;
  if (show) $('#backupBannerTxt').textContent = days === null ? `${n} jours notés, aucune sauvegarde. 1 tap suffit.` : `Dernière sauvegarde il y a ${days} jours.`;
}

/* =========================================================
   16. Démarrage
   ========================================================= */
$$('.tab').forEach(t => t.addEventListener('click', () => show(t.dataset.view)));
window.addEventListener('popstate', () => show((history.state && history.state.v) || 'journal', true));
$$('#histoFilter .chip').forEach(c => c.addEventListener('click', () => {
  HFILTER = c.dataset.f; $$('#histoFilter .chip').forEach(x => x.classList.toggle('is-on', x === c)); buzz(5); renderHisto();
}));
bindJournal();
bindExport();
bindSettings();
// Barre du haut : verre dépoli dès qu'on défile
const onScroll = () => $('#top').classList.toggle('is-scrolled', window.scrollY > 8);
window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
$('#bannerBackup').addEventListener('click', () => $('#backup').click());
refreshBackupInfo();
getMeta('tipDone').then(v => { TIP_DONE = !!v; $('#tip').hidden = TIP_DONE; });
loadDay(today());
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch(() => {});
