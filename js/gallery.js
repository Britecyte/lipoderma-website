/**
 * Gallery — filterable before/after case grid with a drag comparison and lightbox.
 */

const DATA_URL = new URL('../data/gallery.json?v=20261202a', import.meta.url).href;
const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (s) => s.replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

function resolvePath(p) {
  if (!p) return '';
  if (/^(https?:|data:|\/|\.\.\/)/.test(p)) return p;
  return `../${p.replace(/^\.\//, '')}?v=20261203a`;
}

function framesFor(ex) {
  if (Array.isArray(ex.frames) && ex.frames.length >= 2) {
    return ex.frames.map((frame) => ({
      src: resolvePath(frame.src),
      label: frame.label || ''
    }));
  }
  const { before, after } = pairPaths(ex);
  return [
    { src: before, label: 'Before' },
    { src: after, label: 'After' }
  ];
}

function caseMedia(ex) {
  const frames = framesFor(ex);
  if (frames.length > 2) {
    return `<div class="compare" data-case-compare data-frames="${fmt(JSON.stringify(frames))}">
      <img class="compare-frame" src="${fmt(frames[0].src)}" alt="${fmt(frames[0].label)}" />
      <span class="compare-handle" aria-hidden="true"></span>
      <span class="compare-tag compare-tag--before">${fmt(frames[0].label)}</span>
      <input type="range" min="0" max="100" value="${100 / frames.length / 2}" class="visually-hidden" aria-label="Choose a photo" data-compare-range />
    </div>`;
  }

  const before = frames[0];
  const after = frames[1];
  const align = ex.slug === 'angie-full-face' ? ' align-angie-results' : '';
  const portrait = ['under-eyes-ptak', 'midface-platform', 'midface-front-beccio'].includes(ex.slug) ? ' is-portrait' : '';
  return `<div class="compare${align}${portrait}" data-case-compare>
    <img class="compare-before" src="${fmt(before.src)}" alt="${fmt(before.label)}" loading="lazy" />
    <img class="compare-after" src="${fmt(after.src)}" alt="${fmt(after.label)}" loading="lazy" />
    <span class="compare-handle" aria-hidden="true"></span>
    <span class="compare-tag compare-tag--before">${fmt(before.label)}</span>
    <span class="compare-tag compare-tag--after">${fmt(after.label)}</span>
    <input type="range" min="0" max="100" value="50" class="visually-hidden" aria-label="Reveal before or after" data-compare-range />
  </div>`;
}

function readFrames(el) {
  if (!el.dataset.frames) return [];
  try { return JSON.parse(el.dataset.frames); }
  catch { return []; }
}

function pairPaths(ex) {
  return {
    before: ex.before ? resolvePath(ex.before) : `../img/gallery/${ex.slug}-before.webp`,
    after: ex.after ? resolvePath(ex.after) : `../img/gallery/${ex.slug}-after.webp`,
  };
}

/* Two-photo wipe. Dragging right reveals more of the before photo, same as the rest of the site. */
function bindCompare(el) {
  const range = el.querySelector('[data-compare-range]');
  let dragging = false;

  const set = (pct) => {
    const v = Math.min(100, Math.max(0, pct));
    el.style.setProperty('--pos', `${v}%`);
    if (range) range.value = String(Math.round(v));
    const frames = readFrames(el);
    if (frames.length < 3) return;
    const index = Math.min(frames.length - 1, Math.floor(Math.min(v, 99.999) / 100 * frames.length));
    const frame = frames[index];
    const photo = el.querySelector('.compare-frame');
    if (photo && photo.getAttribute('src') !== frame.src) photo.src = frame.src;
    const tag = el.querySelector('.compare-tag--before');
    if (tag) tag.textContent = frame.label;
  };

  const pctFrom = (e) => {
    const r = el.getBoundingClientRect();
    const x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    return (x / r.width) * 100;
  };

  el.addEventListener('pointerdown', (e) => {
    dragging = true;
    el.setPointerCapture?.(e.pointerId);
    set(pctFrom(e));
  });
  el.addEventListener('pointermove', (e) => { if (dragging) set(pctFrom(e)); });
  const end = () => { dragging = false; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', end);

  range?.addEventListener('input', () => set(Number(range.value)));
  set(range ? Number(range.value) : 50);
}

async function boot() {
  const year = document.querySelector('[data-year-cases]');
  const grid = document.querySelector('[data-cases]');
  const lb = document.querySelector('[data-lightbox]');
  if (!grid) return;

  let categories = [];
  try {
    const res = await fetch(DATA_URL);
    categories = (await res.json()).categories || [];
  } catch {
    grid.innerHTML = '<p class="case-empty">Case documentation is temporarily unavailable.</p>';
    return;
  }

  const cardHtml = (cat, ex) => {
    const photo = Array.isArray(ex.row)
      ? `<div class="case-row">${ex.row.map((frame) => `
          <figure>
            <img src="${fmt(resolvePath(frame.src))}" alt="${fmt(frame.label || 'Hands')}" loading="lazy" />
            ${frame.label ? `<figcaption>${fmt(frame.label)}</figcaption>` : ''}
          </figure>`).join('')}</div>`
      : ex.image
      ? `<img class="case-photo" src="${fmt(resolvePath(ex.image))}" alt="${fmt(ex.title || 'Before and after')}" loading="lazy" />`
      : caseMedia(ex);
    const credit = ex.courtesy ? `<span class="case-credit">Courtesy of ${fmt(ex.courtesy)}</span>` : '';
    return `
      <article class="case" data-slug="${fmt(ex.slug)}" data-title="${fmt(cat.label)}" data-credit="${fmt(ex.courtesy || '')}">
        <div class="case-media">
          ${photo}
        </div>
        <div class="case-body">
          <span class="case-region">${fmt(cat.label)}</span>
          ${ex.caption ? `<span class="case-credit">${fmt(ex.caption)}</span>` : ''}
          ${credit}
        </div>
      </article>
    `;
  };

  const yearNames = {
    'manu-jaw-row': 'Midface and jawline',
    'hands-row': 'Hand',
  };
  const rowCards = [];
  const otherCards = [];
  categories.forEach((cat) => {
    cat.examples.forEach((ex) => {
      if (Array.isArray(ex.row)) rowCards.push(cardHtml({ ...cat, label: yearNames[ex.slug] || cat.label }, { ...ex, caption: '' }));
      else otherCards.push(cardHtml(cat, ex));
    });
  });

  if (year) year.innerHTML = rowCards.join('');
  grid.innerHTML = otherCards.join('') || '<p class="case-empty">No cases yet.</p>';
  document.querySelectorAll('[data-case-compare]').forEach((el) => {
    bindCompare(el);
    const frames = readFrames(el);
    if (frames.length > 2) {
      const range = el.querySelector('[data-compare-range]');
      range?.dispatchEvent(new Event('input'));
    }
  });

  /* ── lightbox ─────────────────────────────────────────── */
  const lbTitle = lb.querySelector('[data-lb-title]');
  const lbCredit = lb.querySelector('[data-lb-credit]');
  let lastFocus = null;

  const open = (card) => {
    const compare = card.querySelector('[data-case-compare]');
    const row = card.querySelector('.case-row');
    const lbCompare = lb.querySelector('[data-lightbox-compare]');
    const lbRow = lb.querySelector('[data-lb-row]');
    if (!compare && !row) return;
    lastFocus = document.activeElement;
    if (row) {
      lbCompare.hidden = true;
      lbRow.hidden = false;
      lbRow.innerHTML = row.innerHTML;
      lbRow.dataset.slug = card.dataset.slug || '';
      lbRow.querySelectorAll('.is-zoomed').forEach((f) => f.classList.remove('is-zoomed'));
      lbTitle.textContent = card.dataset.title || '';
      const caption = card.querySelector('.case-body .case-credit');
      lbCredit.textContent = card.dataset.credit
        ? `Courtesy of ${card.dataset.credit}`
        : (caption?.textContent || '');
      lb.classList.add('is-open');
      lb.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      lb.querySelector('[data-lightbox-close]')?.focus();
      return;
    }
    lbRow.hidden = true;
    lbRow.innerHTML = '';
    lbCompare.hidden = false;
    const isAngie = card.dataset.slug === 'angie-full-face';
    lbCompare.classList.toggle('align-angie-results', isAngie);
    const frames = readFrames(compare);
    const framePhoto = lbCompare.querySelector('[data-lb-frame]');
    const ticks = lbCompare.querySelector('[data-lb-ticks]');
    const before = lbCompare.querySelector('[data-lb-before]');
    const after = lbCompare.querySelector('[data-lb-after]');
    const tagAfter = lbCompare.querySelector('.compare-tag--after');
    if (frames.length > 2) {
      lbCompare.dataset.frames = compare.dataset.frames;
      if (before) before.hidden = true;
      if (after) after.hidden = true;
      if (tagAfter) tagAfter.hidden = true;
      if (framePhoto) framePhoto.hidden = false;
      if (ticks) ticks.hidden = true;
      lbCompare.style.setProperty('--pos', `${100 / frames.length / 2}%`);
    } else {
      delete lbCompare.dataset.frames;
      const beforeEl = compare.querySelector('.compare-before');
      if (isAngie) {
        lbCompare.style.aspectRatio = '';
      } else if (beforeEl?.naturalWidth && beforeEl?.naturalHeight) {
        lbCompare.style.aspectRatio = `${beforeEl.naturalWidth} / ${beforeEl.naturalHeight}`;
      } else {
        lbCompare.style.aspectRatio = '';
      }
      if (before) {
        before.hidden = false;
        before.src = beforeEl?.src || '';
        before.onload = () => {
          if (!isAngie && before.naturalWidth && before.naturalHeight) {
            lbCompare.style.aspectRatio = `${before.naturalWidth} / ${before.naturalHeight}`;
          }
        };
      }
      if (after) { after.hidden = false; after.src = compare.querySelector('.compare-after')?.src || ''; }
      if (tagAfter) tagAfter.hidden = false;
      if (framePhoto) framePhoto.hidden = true;
      if (ticks) ticks.hidden = true;
      lbCompare.style.setProperty('--pos', '50%');
    }
    if (!lbCompare._compareBound) {
      bindCompare(lbCompare);
      lbCompare._compareBound = true;
    }
    lbCompare.querySelector('[data-compare-range]')?.dispatchEvent(new Event('input'));
    lbTitle.textContent = card.dataset.title || '';
    lbCredit.textContent = card.dataset.credit ? `Courtesy of ${card.dataset.credit}` : '';
    lb.classList.add('is-open');
    lb.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    lb.querySelector('[data-lightbox-close]')?.focus();
  };

  const close = () => {
    lb.classList.remove('is-open');
    lb.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    try { lastFocus?.focus?.(); } catch { /* ignore */ }
  };

  const onCardClick = (e) => {
    const card = e.target.closest('.case');
    if (!card) return;
    open(card);
  };
  grid.addEventListener('click', onCardClick);
  year?.addEventListener('click', onCardClick);

  // Click-to-zoom on the 3-photo sets while the lightbox is open.
  const lbRowEl = lb.querySelector('[data-lb-row]');
  lbRowEl?.addEventListener('click', (e) => {
    const fig = e.target.closest('figure');
    const img = fig?.querySelector('img');
    if (!fig || !img) return;
    const on = !fig.classList.contains('is-zoomed');
    lbRowEl.querySelectorAll('figure.is-zoomed').forEach((f) => { f.classList.remove('is-zoomed'); f.querySelector('img').style.transformOrigin = ''; });
    if (on) {
      fig.classList.add('is-zoomed');
      const r = fig.getBoundingClientRect();
      img.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
    }
  });
  lbRowEl?.addEventListener('mousemove', (e) => {
    const fig = e.target.closest('figure.is-zoomed');
    if (!fig) return;
    const r = fig.getBoundingClientRect();
    fig.querySelector('img').style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
  });

  // Capture phase so the close control wins even if the photo layer sits on top.
  document.addEventListener('pointerdown', (e) => {
    if (!lb.classList.contains('is-open')) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-lightbox-close]')) {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (t.closest('[data-lightbox]') && !t.closest('[data-lightbox-compare], [data-lb-row]')) close();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && lb.classList.contains('is-open')) close();
  });

  if (REDUCED) document.querySelectorAll('.reveal').forEach(el => el.classList.add('is-visible'));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
