import { initStage } from './stage.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!reduced) document.documentElement.classList.add('js-motion');

/* ---------- rolling figures ---------- */
function buildRoll(el) {
  const text = el.dataset.roll;
  el.textContent = '';
  el.setAttribute('aria-label', text);
  const wrap = document.createElement('span');
  wrap.className = 'roll';
  wrap.setAttribute('aria-hidden', 'true');
  const strips = [];
  [...text].forEach((ch, i) => {
    if (/\d/.test(ch)) {
      const col = document.createElement('span');
      col.className = 'roll__col';
      const strip = document.createElement('span');
      strip.className = 'roll__strip';
      for (let k = 0; k < 20; k++) {
        const d = document.createElement('span');
        d.textContent = k % 10;
        strip.appendChild(d);
      }
      strip.style.transitionDelay = `${i * 90}ms`;
      col.appendChild(strip);
      wrap.appendChild(col);
      strips.push([strip, 10 + Number(ch)]);
    } else {
      const s = document.createElement('span');
      s.className = 'roll__static';
      s.textContent = ch;
      wrap.appendChild(s);
    }
  });
  el.appendChild(wrap);
  return () => strips.forEach(([strip, n]) => (strip.style.transform = `translateY(-${n}em)`));
}

if (!reduced) {
  const rolls = [...document.querySelectorAll('[data-roll]')].map((el) => [el, buildRoll(el)]);
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const r = rolls.find(([el]) => el === en.target);
      requestAnimationFrame(() => requestAnimationFrame(r[1]));
      io.unobserve(en.target);
    });
  }, { threshold: 0.6 });
  rolls.forEach(([el]) => io.observe(el));
}

/* ---------- reveal on scroll ---------- */
if (!reduced) {
  const targets = document.querySelectorAll(
    '.ch__head, .big, .subjects, .pair, .flow, .ledger, .books, .apply, .rubric, .daybook, .awards, .rules, .board, .timeline, .ask, .lesson, .examples'
  );
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
    });
  }, { rootMargin: '0px 0px -8% 0px' });
  targets.forEach((t) => { t.classList.add('reveal'); io.observe(t); });
}

/* ---------- tabs ---------- */
const TABS = [...document.querySelectorAll('.tabs [role="tab"]')].map((b) => ({ id: b.dataset.tab, label: b.textContent, btn: b }));
const panels = document.querySelectorAll('main [data-tab]');
const indexItems = document.querySelectorAll('.index li[data-tab]');
const nextNav = document.querySelector('.next');
let current = null;

function showTab(id, { scrollTo = null, push = true } = {}) {
  const tab = TABS.find((t) => t.id === id) || TABS[0];
  current = tab.id;
  document.body.dataset.tab = tab.id;
  TABS.forEach((t) => {
    const on = t.id === tab.id;
    t.btn.setAttribute('aria-selected', on);
    t.btn.tabIndex = on ? 0 : -1;
  });
  const strip = document.querySelector('.tabs');
  if (strip.scrollWidth > strip.clientWidth) strip.scrollTo({ left: tab.btn.offsetLeft - (strip.clientWidth - tab.btn.offsetWidth) / 2, behavior: 'smooth' });
  panels.forEach((el) => (el.hidden = el.dataset.tab !== tab.id));
  indexItems.forEach((li) => (li.hidden = li.dataset.tab !== tab.id));

  const i = TABS.indexOf(tab);
  const prev = TABS[i - 1], next = TABS[i + 1];
  nextNav.innerHTML =
    (prev ? `<a href="#${prev.id}" data-go="${prev.id}" class="next__prev"><span>Previous</span>${prev.label}</a>` : '<span></span>') +
    (next ? `<a href="#${next.id}" data-go="${next.id}" class="next__next"><span>Next</span>${next.label}</a>` : '');

  if (push && location.hash.slice(1) !== tab.id) history.pushState(null, '', '#' + tab.id);
  if (scrollTo) {
    const el = document.getElementById(scrollTo);
    const y = el.getBoundingClientRect().top + window.scrollY - (document.querySelector('.bar').offsetHeight + 8);
    window.scrollTo({ top: y, behavior: 'instant' });
  } else {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  window.dispatchEvent(new Event('tabchange'));
}

function route(push = false) {
  const h = decodeURIComponent(location.hash.slice(1));
  if (TABS.some((t) => t.id === h)) return showTab(h, { push });
  const el = h && document.getElementById(h);
  if (el && el.dataset.tab) return showTab(el.dataset.tab, { scrollTo: h, push });
  showTab('overview', { push });
}

TABS.forEach((t) => t.btn.addEventListener('click', () => showTab(t.id)));
document.querySelector('.tabs').addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const i = TABS.findIndex((t) => t.id === current);
  const n = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
  showTab(n.id); n.btn.focus();
});
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) { e.preventDefault(); showTab(go.dataset.go); return; }
  const a = e.target.closest('.index a');
  if (a) { e.preventDefault(); const id = a.getAttribute('href').slice(1); showTab(document.getElementById(id).dataset.tab, { scrollTo: id }); }
  const home = e.target.closest('.bar__name');
  if (home) { e.preventDefault(); showTab('overview'); }
});
window.addEventListener('popstate', () => route(false));
route(false);

/* ---------- chapter index ---------- */
const links = new Map([...document.querySelectorAll('.index a')].map((a) => [a.getAttribute('href').slice(1), a]));
const chapterIO = new IntersectionObserver((entries) => {
  entries.forEach((en) => {
    if (!en.isIntersecting) return;
    links.forEach((a) => a.classList.remove('is-active'));
    links.get(en.target.id)?.classList.add('is-active');
  });
}, { rootMargin: '-45% 0px -50% 0px' });
document.querySelectorAll('.ch[id]').forEach((s) => chapterIO.observe(s));

/* ---------- pricing calculator ---------- */
const calc = document.getElementById('calc');
if (calc) {
  const fmt = (n) => (n < 0 ? '−' : '') + '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN');
  const out = (k) => calc.querySelector(`[data-out="${k}"]`);
  const update = () => {
    const cost = Math.max(0, Number(calc.cost.value) || 0);
    const price = Math.max(0, Number(calc.price.value) || 0);
    const units = Math.max(0, Math.floor(Number(calc.units.value) || 0));
    const sales = price * units;
    const csr = sales * 0.5;
    const cogs = cost * units;
    const net = sales - csr - cogs;
    out('sales').textContent = fmt(sales);
    out('csr').textContent = fmt(csr);
    out('cogs').textContent = fmt(cogs);
    out('net').textContent = fmt(net);
    out('net').parentElement.classList.toggle('is-loss', net < 0);
  };
  calc.addEventListener('input', update);
  calc.addEventListener('submit', (e) => e.preventDefault());
  update();
}

initStage();
