// Whimp hub — zero-build vanilla ES module.
// Reads data/whims.json and renders search, filters, views, the stage drawer and the command menu.

const STORE = {
  theme: 'whimp.theme',
  favs: 'whimp.favorites',
  recent: 'whimp.recent',
  view: 'whimp.view',
  sort: 'whimp.sort',
};

const THEMES = [
  { id: 'midnight', name: 'Midnight Ink', icon: '☾', swatch: 'linear-gradient(135deg,#0d0c12 50%,#e7b27a 50%)' },
  { id: 'lotus', name: 'Lotus Dusk', icon: '✿', swatch: 'linear-gradient(135deg,#160f1a 50%,#f4a6c1 50%)' },
  { id: 'paper', name: 'Warm Paper', icon: '☀', swatch: 'linear-gradient(135deg,#f6efe3 50%,#b5652f 50%)' },
];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ls = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};

const state = {
  whims: [],
  query: '',
  category: 'all',
  tags: new Set(),
  sort: ls.get(STORE.sort, 'pinned'),
  view: ls.get(STORE.view, 'grid'),
  favs: new Set(ls.get(STORE.favs, [])),
  recent: ls.get(STORE.recent, []),
  theme: document.documentElement.dataset.theme || 'midnight',
  stageSlug: null,
  paletteIndex: 0,
  paletteItems: [],
};

const el = {
  search: $('#search'), clearSearch: $('#clearSearch'), dock: $('#dock'), tags: $('#tags'),
  sort: $('#sort'), results: $('#results'), count: $('#count'), reset: $('#resetFilters'),
  empty: $('#empty'), emptyText: $('#emptyText'), heroStats: $('#heroStats'),
  stage: $('#stage'), stageFrame: $('#stageFrame'), stageTitle: $('#stageTitle'), stageEmoji: $('#stageEmoji'),
  stageFav: $('#stageFav'), stageFull: $('#stageFull'), stageCopy: $('#stageCopy'), stageLoading: $('#stageLoading'),
  palette: $('#palette'), paletteInput: $('#paletteInput'), paletteList: $('#paletteList'),
  themeBtn: $('#themeBtn'), themeIcon: $('#themeIcon'), toast: $('#toast'), orb: $('#orb'),
};

/* ---------- helpers ---------- */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function tokens(q) {
  return q.toLowerCase().split(/\s+/).map((t) => t.trim()).filter(Boolean);
}

function highlight(text, toks) {
  const src = String(text ?? '');
  if (!toks.length) return esc(src);
  const lower = src.toLowerCase();
  const ranges = [];
  for (const t of toks) {
    let i = 0;
    while ((i = lower.indexOf(t, i)) !== -1) { ranges.push([i, i + t.length]); i += t.length; }
  }
  if (!ranges.length) return esc(src);
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else merged.push([...r]);
  }
  let out = '', pos = 0;
  for (const [a, b] of merged) { out += esc(src.slice(pos, a)) + '<mark>' + esc(src.slice(a, b)) + '</mark>'; pos = b; }
  return out + esc(src.slice(pos));
}

function haystack(w) {
  return [w.title, w.subtitle, w.category, w.slug, w.date, formatDate(w.date), ...(w.tags || [])].join(' \u0001 ').toLowerCase();
}

function formatDate(d) {
  if (!d) return '';
  const dt = new Date(d + 'T00:00:00');
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function whimPath(w) {
  return w.path || ('items/' + w.slug + '/');
}

function bySlug(slug) { return state.whims.find((w) => w.slug === slug); }

let toastTimer;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, 1800);
}

/* ---------- theme ---------- */

function setTheme(id, announce = true) {
  if (!THEMES.some((t) => t.id === id)) id = 'midnight';
  state.theme = id;
  document.documentElement.dataset.theme = id;
  ls.set(STORE.theme, id);
  const t = THEMES.find((x) => x.id === id);
  el.themeIcon.textContent = t.icon;
  el.themeBtn.setAttribute('aria-label', 'Theme: ' + t.name + '. Switch theme');
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.body).backgroundColor;
  if (announce) toast(t.name);
}

function cycleTheme() {
  const i = THEMES.findIndex((t) => t.id === state.theme);
  setTheme(THEMES[(i + 1) % THEMES.length].id);
}

/* ---------- favorites & recent ---------- */

function toggleFav(slug) {
  if (state.favs.has(slug)) { state.favs.delete(slug); toast('Removed from favorites'); }
  else { state.favs.add(slug); toast('Added to favorites ★'); }
  ls.set(STORE.favs, [...state.favs]);
  render();
  syncStageFav();
}

function pushRecent(slug) {
  state.recent = [slug, ...state.recent.filter((s) => s !== slug)].slice(0, 8);
  ls.set(STORE.recent, state.recent);
}

/* ---------- filtering ---------- */

function categories() {
  const map = new Map();
  for (const w of state.whims) map.set(w.category || 'Other', (map.get(w.category || 'Other') || 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function matchesQuery(w, toks) {
  if (!toks.length) return true;
  const h = haystack(w);
  return toks.every((t) => h.includes(t));
}

function filtered() {
  const toks = tokens(state.query);
  let list = state.whims.filter((w) => {
    if (!matchesQuery(w, toks)) return false;
    if (state.category === 'favorites') { if (!state.favs.has(w.slug)) return false; }
    else if (state.category === 'recent') { if (!state.recent.includes(w.slug)) return false; }
    else if (state.category !== 'all' && (w.category || 'Other') !== state.category) return false;
    for (const t of state.tags) if (!(w.tags || []).includes(t)) return false;
    return true;
  });
  const dateCmp = (a, b) => String(a.date || '').localeCompare(String(b.date || ''));
  if (state.sort === 'newest') list.sort((a, b) => dateCmp(b, a) || a.title.localeCompare(b.title));
  else if (state.sort === 'oldest') list.sort(dateCmp);
  else if (state.sort === 'az') list.sort((a, b) => a.title.localeCompare(b.title));
  else list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || dateCmp(b, a));
  if (state.category === 'recent' && state.sort === 'pinned') {
    list.sort((a, b) => state.recent.indexOf(a.slug) - state.recent.indexOf(b.slug));
  }
  return list;
}

function filtersActive() {
  return !!state.query || state.category !== 'all' || state.tags.size > 0;
}

/* ---------- render ---------- */

function renderDock() {
  const cats = categories();
  const favCount = state.whims.filter((w) => state.favs.has(w.slug)).length;
  const recentCount = state.recent.filter((s) => bySlug(s)).length;
  const items = [
    { id: 'all', label: 'All', n: state.whims.length },
    ...cats.map(([c, n]) => ({ id: c, label: c, n })),
    { id: 'favorites', label: '★ Favorites', n: favCount },
    { id: 'recent', label: 'Recent', n: recentCount },
  ];
  if (!items.some((i) => i.id === state.category)) state.category = 'all';
  el.dock.innerHTML = '<span class="dock-pill" aria-hidden="true"></span>' + items.map((i) =>
    '<button class="dock-btn" type="button" role="tab" data-cat="' + esc(i.id) + '" aria-selected="' + (i.id === state.category) + '">' +
    esc(i.label) + '<span class="n">' + i.n + '</span></button>').join('');
  moveDockPill();
}

function moveDockPill() {
  const pill = $('.dock-pill', el.dock);
  const active = $('.dock-btn[aria-selected="true"]', el.dock);
  if (!pill || !active) return;
  pill.style.width = active.offsetWidth + 'px';
  pill.style.transform = 'translateX(' + active.offsetLeft + 'px)';
  // keep active pill visible on small screens
  const wrap = el.dock.parentElement;
  const left = active.offsetLeft, right = left + active.offsetWidth;
  if (left < wrap.scrollLeft) wrap.scrollTo({ left: Math.max(0, left - 16), behavior: 'smooth' });
  else if (right > wrap.scrollLeft + wrap.clientWidth) wrap.scrollTo({ left: right - wrap.clientWidth + 16, behavior: 'smooth' });
}

function renderTags() {
  const counts = new Map();
  for (const w of state.whims) for (const t of w.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
  const tags = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  el.tags.innerHTML = tags.map(([t, n]) =>
    '<button class="tag" type="button" data-tag="' + esc(t) + '" aria-pressed="' + state.tags.has(t) + '">#' + esc(t) + '<span class="n">' + n + '</span></button>').join('');
}

function cardHTML(w, i, toks) {
  const fav = state.favs.has(w.slug);
  const chips = (w.tags || []).slice(0, 4).map((t) => '<span class="chip">#' + highlight(t, toks) + '</span>').join('');
  return '<article class="card" style="--i:' + i + ';--card-accent:' + esc(w.accent || 'var(--accent)') + '" data-slug="' + esc(w.slug) + '">' +
    '<button class="card-open" type="button" data-open="' + esc(w.slug) + '" aria-label="Open ' + esc(w.title) + '" style="position:absolute;inset:0;z-index:2;border:0;background:transparent;border-radius:inherit"></button>' +
    '<div class="card-cover">' +
      '<span class="card-cat">' + highlight(w.category || 'Other', toks) + '</span>' +
      (w.pinned ? '<span class="card-pin">📌 pinned</span>' : '') +
      '<span class="card-emoji" aria-hidden="true">' + esc(w.emoji || '✦') + '</span>' +
    '</div>' +
    '<div class="card-body">' +
      '<h3 class="card-title">' + highlight(w.title, toks) + '</h3>' +
      '<p class="card-sub">' + highlight(w.subtitle || '', toks) + '</p>' +
      '<div class="card-meta">' + chips + '<span class="card-date">' + highlight(formatDate(w.date), toks) + '</span></div>' +
      '<button class="fav-btn" type="button" data-fav="' + esc(w.slug) + '" aria-pressed="' + fav + '" aria-label="' + (fav ? 'Remove from' : 'Add to') + ' favorites" style="z-index:3">' + (fav ? '★' : '☆') + '</button>' +
    '</div>' +
  '</article>';
}

function render() {
  renderDock();
  renderTags();
  const list = filtered();
  const toks = tokens(state.query);
  el.results.className = 'results ' + state.view;
  el.results.innerHTML = list.map((w, i) => cardHTML(w, i, toks)).join('');
  $$('.view-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  el.sort.value = state.sort;

  const total = state.whims.length;
  const q = state.query.trim();
  el.count.textContent = list.length === total
    ? total + (total === 1 ? ' whim' : ' whims')
    : list.length + ' of ' + total + ' whims' + (q ? ' match “' + q + '”' : '');
  el.reset.hidden = !filtersActive();
  el.clearSearch.hidden = !state.query;
  el.empty.hidden = list.length > 0;
  el.results.hidden = list.length === 0;
  if (!list.length) {
    el.emptyText.textContent = q ? 'No whim matches “' + q + '” with these filters.' : 'Nothing here yet with these filters.';
  }

  const cats = categories().length;
  el.heroStats.innerHTML =
    '<span class="stat"><b>' + total + '</b> whims</span>' +
    '<span class="stat"><b>' + cats + '</b> ' + (cats === 1 ? 'category' : 'categories') + '</span>' +
    '<span class="stat"><b>' + state.favs.size + '</b> favorites</span>';
}

/* ---------- stage drawer ---------- */

let lastFocus = null;

function openStage(slug, { pushHash = true } = {}) {
  const w = bySlug(slug);
  if (!w) { toast('That whim could not be found'); return; }
  closePalette(false);
  lastFocus = document.activeElement;
  state.stageSlug = slug;
  el.stageTitle.textContent = w.title;
  el.stageEmoji.textContent = w.emoji || '✦';
  el.stageFull.href = whimPath(w);
  el.stageFrame.title = w.title;
  el.stageLoading.classList.remove('done');
  el.stageLoading.textContent = 'opening…';
  if (el.stageFrame.getAttribute('src') !== whimPath(w)) el.stageFrame.src = whimPath(w);
  else el.stageLoading.classList.add('done');
  syncStageFav();
  el.stage.hidden = false;
  el.stage.setAttribute('aria-hidden', 'false');
  el.stage.classList.remove('closing');
  document.body.classList.add('lock');
  pushRecent(slug);
  render();
  if (pushHash) {
    const h = '#whim=' + encodeURIComponent(slug);
    if (location.hash !== h) history.pushState({ whim: slug }, '', h);
  }
  setTimeout(() => $('#stageClose').focus({ preventScroll: true }), 50);
}

function closeStage({ pushHash = true } = {}) {
  if (el.stage.hidden) return;
  el.stage.classList.add('closing');
  const finish = () => {
    el.stage.hidden = true;
    el.stage.setAttribute('aria-hidden', 'true');
    el.stage.classList.remove('closing');
    el.stageFrame.removeAttribute('src');
    document.body.classList.remove('lock');
    state.stageSlug = null;
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  };
  setTimeout(finish, 200);
  if (pushHash && location.hash.startsWith('#whim=')) {
    if (history.state && history.state.whim) history.back();
    else history.replaceState(null, '', location.pathname + location.search);
  }
}

function syncStageFav() {
  const fav = state.stageSlug && state.favs.has(state.stageSlug);
  el.stageFav.textContent = fav ? '★' : '☆';
  el.stageFav.setAttribute('aria-pressed', String(!!fav));
  el.stageFav.setAttribute('aria-label', fav ? 'Remove from favorites' : 'Add to favorites');
}

function shareLink(slug) {
  const url = new URL(location.href);
  url.hash = 'whim=' + encodeURIComponent(slug);
  return url.toString();
}

async function copyLink(slug) {
  const url = shareLink(slug);
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    toast(ok ? 'Link copied' : url);
  }
}

function hashSlug() {
  const m = location.hash.match(/^#whim=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function syncFromHash() {
  const slug = hashSlug();
  if (slug) { if (state.stageSlug !== slug) openStage(slug, { pushHash: false }); }
  else if (!el.stage.hidden) closeStage({ pushHash: false });
}

/* ---------- surprise ---------- */

function surprise() {
  const pool = filtered();
  const list = pool.length ? pool : state.whims;
  if (!list.length) return;
  let pick = list[Math.floor(Math.random() * list.length)];
  if (list.length > 1 && pick.slug === state.stageSlug) pick = list[(list.indexOf(pick) + 1) % list.length];
  openStage(pick.slug);
}

/* ---------- command palette ---------- */

function paletteModel() {
  const q = el.paletteInput.value.trim();
  const toks = tokens(q);
  const rows = [];
  if (q) {
    const hits = state.whims.filter((w) => matchesQuery(w, toks));
    rows.push({ type: 'label', text: hits.length + (hits.length === 1 ? ' whim' : ' whims') + ' found' });
    hits.forEach((w) => rows.push({ type: 'whim', w, toks }));
    if (!hits.length) rows.push({ type: 'empty', text: 'No whim matches “' + q + '”' });
    return rows;
  }
  rows.push({ type: 'label', text: 'Quick actions' });
  rows.push({ type: 'action', id: 'surprise', icon: '🎲', title: 'Surprise me', sub: 'Open a random whim' });
  rows.push({ type: 'action', id: 'favorites', icon: '★', title: 'Favorites', sub: state.favs.size + ' starred' });
  rows.push({ type: 'action', id: 'recent', icon: '🕘', title: 'Recently visited', sub: state.recent.length + (state.recent.length === 1 ? ' whim' : ' whims') });
  rows.push({ type: 'action', id: 'clear', icon: '↺', title: 'Show everything', sub: 'Clear search and filters' });

  const recent = state.recent.map(bySlug).filter(Boolean).slice(0, 4);
  if (recent.length) {
    rows.push({ type: 'label', text: 'Recently visited' });
    recent.forEach((w) => rows.push({ type: 'whim', w, toks: [] }));
  }
  const favs = state.whims.filter((w) => state.favs.has(w.slug));
  if (favs.length) {
    rows.push({ type: 'label', text: 'Favorites' });
    favs.forEach((w) => rows.push({ type: 'whim', w, toks: [] }));
  }
  rows.push({ type: 'label', text: 'Categories' });
  rows.push({ type: 'cats' });
  rows.push({ type: 'label', text: 'All whims' });
  state.whims.forEach((w) => rows.push({ type: 'whim', w, toks: [] }));
  rows.push({ type: 'label', text: 'Theme' });
  rows.push({ type: 'themes' });
  return rows;
}

function renderPalette() {
  const rows = paletteModel();
  const items = [];
  let html = '';
  for (const r of rows) {
    if (r.type === 'label') html += '<li class="p-label" role="presentation">' + esc(r.text) + '</li>';
    else if (r.type === 'empty') html += '<li class="p-empty" role="presentation">' + esc(r.text) + '</li>';
    else if (r.type === 'whim') {
      const idx = items.length; items.push({ kind: 'whim', slug: r.w.slug });
      const fav = state.favs.has(r.w.slug) ? '★' : '';
      html += '<li role="option" id="popt-' + idx + '"><button class="p-item" type="button" data-pidx="' + idx + '" tabindex="-1">' +
        '<span class="p-ico" aria-hidden="true">' + esc(r.w.emoji || '✦') + '</span>' +
        '<span class="p-text"><span class="p-title">' + highlight(r.w.title, r.toks) + '</span><span class="p-sub">' + highlight(r.w.subtitle || '', r.toks) + '</span></span>' +
        '<span class="p-end">' + fav + ' ' + esc(r.w.category || '') + '</span></button></li>';
    } else if (r.type === 'action') {
      const idx = items.length; items.push({ kind: 'action', id: r.id });
      html += '<li role="option" id="popt-' + idx + '"><button class="p-item" type="button" data-pidx="' + idx + '" tabindex="-1">' +
        '<span class="p-ico" aria-hidden="true">' + r.icon + '</span>' +
        '<span class="p-text"><span class="p-title">' + esc(r.title) + '</span><span class="p-sub">' + esc(r.sub) + '</span></span></button></li>';
    } else if (r.type === 'cats') {
      html += '<li role="presentation"><div class="p-cats">' + [['all', 'All', state.whims.length], ...categories().map(([c, n]) => [c, c, n])].map(([id, label, n]) => {
        const idx = items.length; items.push({ kind: 'cat', id });
        return '<button class="p-cat" type="button" data-pidx="' + idx + '" tabindex="-1">' + esc(label) + '<span class="n">' + n + '</span></button>';
      }).join('') + '</div></li>';
    } else if (r.type === 'themes') {
      html += '<li role="presentation"><div class="p-themes">' + THEMES.map((t) => {
        const idx = items.length; items.push({ kind: 'theme', id: t.id });
        return '<button class="p-theme" type="button" data-pidx="' + idx + '" tabindex="-1" aria-pressed="' + (t.id === state.theme) + '"><span class="sw" style="background:' + t.swatch + '"></span>' + esc(t.name) + '</button>';
      }).join('') + '</div></li>';
    }
  }
  el.paletteList.innerHTML = html;
  state.paletteItems = items;
  state.paletteIndex = Math.min(state.paletteIndex, Math.max(0, items.length - 1));
  paintPaletteActive(false);
}

function paintPaletteActive(scroll = true) {
  $$('[data-pidx]', el.paletteList).forEach((b) => {
    const on = Number(b.dataset.pidx) === state.paletteIndex;
    b.classList.toggle('active', on);
    if (on && scroll) b.scrollIntoView({ block: 'nearest' });
  });
  el.paletteInput.setAttribute('aria-activedescendant', 'popt-' + state.paletteIndex);
}

function runPaletteItem(idx) {
  const it = state.paletteItems[idx];
  if (!it) return;
  if (it.kind === 'whim') { openStage(it.slug); return; }
  if (it.kind === 'theme') { setTheme(it.id); renderPalette(); return; }
  if (it.kind === 'cat') { state.category = it.id; closePalette(); render(); scrollToResults(); return; }
  if (it.kind === 'action') {
    if (it.id === 'surprise') { surprise(); return; }
    if (it.id === 'favorites') { state.category = 'favorites'; closePalette(); render(); scrollToResults(); return; }
    if (it.id === 'recent') { state.category = 'recent'; closePalette(); render(); scrollToResults(); return; }
    if (it.id === 'clear') { resetFilters(); closePalette(); return; }
  }
}

function scrollToResults() {
  $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function openPalette() {
  if (!el.stage.hidden) { /* allow menu over stage? close stage first */ }
  lastFocus = document.activeElement;
  el.palette.hidden = false;
  el.palette.setAttribute('aria-hidden', 'false');
  document.body.classList.add('lock');
  el.paletteInput.value = '';
  state.paletteIndex = 0;
  renderPalette();
  setTimeout(() => el.paletteInput.focus({ preventScroll: true }), 60);
}

function closePalette(restore = true) {
  if (el.palette.hidden) return;
  el.palette.hidden = true;
  el.palette.setAttribute('aria-hidden', 'true');
  if (el.stage.hidden) document.body.classList.remove('lock');
  if (restore && lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}

/* ---------- misc ---------- */

function resetFilters() {
  state.query = ''; state.category = 'all'; state.tags.clear();
  el.search.value = '';
  render();
}

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

/* ---------- events ---------- */

function bind() {
  el.search.addEventListener('input', () => { state.query = el.search.value; render(); });
  el.clearSearch.addEventListener('click', () => { state.query = ''; el.search.value = ''; render(); el.search.focus(); });
  el.search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { state.query = ''; el.search.value = ''; render(); }
    if (e.key === 'Enter') { const first = filtered()[0]; if (first) openStage(first.slug); }
  });

  el.dock.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    state.category = b.dataset.cat;
    render();
  });

  el.tags.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tag]');
    if (!b) return;
    const t = b.dataset.tag;
    if (state.tags.has(t)) state.tags.delete(t); else state.tags.add(t);
    render();
  });

  el.sort.addEventListener('change', () => { state.sort = el.sort.value; ls.set(STORE.sort, state.sort); render(); });

  $$('.view-btn').forEach((b) => b.addEventListener('click', () => {
    state.view = b.dataset.view; ls.set(STORE.view, state.view); render();
  }));

  el.results.addEventListener('click', (e) => {
    const fav = e.target.closest('[data-fav]');
    if (fav) { e.stopPropagation(); fav.classList.remove('pop'); void fav.offsetWidth; toggleFav(fav.dataset.fav); requestAnimationFrame(() => { const again = $('[data-fav="' + CSS.escape(fav.dataset.fav) + '"]', el.results); if (again) again.classList.add('pop'); }); return; }
    const open = e.target.closest('[data-open]');
    if (open) openStage(open.dataset.open);
  });

  $('#resetFilters').addEventListener('click', resetFilters);
  $('#emptyReset').addEventListener('click', resetFilters);
  $('#surpriseBtn').addEventListener('click', surprise);
  el.themeBtn.addEventListener('click', cycleTheme);
  $('#paletteBtnTop').addEventListener('click', openPalette);
  el.orb.addEventListener('click', openPalette);

  $('#stageClose').addEventListener('click', () => closeStage());
  $$('[data-close-stage]').forEach((b) => b.addEventListener('click', () => closeStage()));
  el.stageFav.addEventListener('click', () => { if (state.stageSlug) { toggleFav(state.stageSlug); el.stageFav.classList.remove('pop'); void el.stageFav.offsetWidth; el.stageFav.classList.add('pop'); } });
  el.stageCopy.addEventListener('click', () => { if (state.stageSlug) copyLink(state.stageSlug); });
  el.stageFrame.addEventListener('load', () => el.stageLoading.classList.add('done'));

  $$('[data-close-palette]').forEach((b) => b.addEventListener('click', () => closePalette()));
  el.paletteInput.addEventListener('input', () => { state.paletteIndex = 0; renderPalette(); });
  el.paletteList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pidx]');
    if (b) runPaletteItem(Number(b.dataset.pidx));
  });
  el.paletteList.addEventListener('pointermove', (e) => {
    const b = e.target.closest('[data-pidx]');
    if (b && e.pointerType === 'mouse') { state.paletteIndex = Number(b.dataset.pidx); paintPaletteActive(false); }
  });

  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); el.palette.hidden ? openPalette() : closePalette(); return; }

    if (!el.palette.hidden) {
      const n = state.paletteItems.length;
      if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); if (n) { state.paletteIndex = (state.paletteIndex + 1) % n; paintPaletteActive(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (n) { state.paletteIndex = (state.paletteIndex - 1 + n) % n; paintPaletteActive(); } }
      else if (e.key === 'Enter') { e.preventDefault(); runPaletteItem(state.paletteIndex); }
      return;
    }

    if (!el.stage.hidden) {
      if (e.key === 'Escape') { e.preventDefault(); closeStage(); }
      return;
    }

    if (e.key === '/' && !isTyping(e)) { e.preventDefault(); el.search.focus(); el.search.select(); }
  });

  window.addEventListener('hashchange', syncFromHash);
  window.addEventListener('popstate', syncFromHash);
  window.addEventListener('resize', moveDockPill);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveDockPill);
}

/* ---------- boot ---------- */

async function boot() {
  setTheme(state.theme, false);
  if (!['grid', 'list', 'shelf'].includes(state.view)) state.view = 'grid';
  if (!['pinned', 'newest', 'oldest', 'az'].includes(state.sort)) state.sort = 'pinned';
  bind();
  try {
    const res = await fetch('data/whims.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    state.whims = (Array.isArray(data) ? data : data.whims || []).filter((w) => w && w.slug);
    state.recent = state.recent.filter((s) => typeof s === 'string');
  } catch (err) {
    el.results.innerHTML = '';
    el.empty.hidden = false;
    el.emptyText.textContent = 'Could not load the whim catalog (data/whims.json). ' + err.message;
    return;
  }
  render();
  syncFromHash();
}

boot();
