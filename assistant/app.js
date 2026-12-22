'use strict';

/* Версия определяется папкой: /assistant/ — только ассистент, корень — ассистент + техник.
   У версий разные ключи localStorage, чтобы данные не смешивались на одном устройстве. */
const BUILD_MODE = /\/assistant(\/|$)/.test(location.pathname) ? 'assistant' : 'full';

/* ============================================================
   ДентПульс — учёт смен, снимков и зуботехнических шаблонов
   Vanilla JS · localStorage · iPhone-first PWA
   ============================================================ */

/* ---------- утилиты ---------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

const nf = new Intl.NumberFormat('ru-RU');
const pad2 = (n) => String(n).padStart(2, '0');
const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, Number(n) || 0));
const num = (value, fallback = 0) => {
  const parsed = parseFloat(String(value ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
};
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const DOW = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const DOW_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

const isoDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseDay = (iso) => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
};
const todayISO = () => isoDate(new Date());
const ymOf = (iso) => String(iso).slice(0, 7);
const currentYm = () => ymOf(todayISO());
const daysInMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};
const startOfMonth = (ym) => `${ym}-01`;
const endOfMonth = (ym) => `${ym}-${pad2(daysInMonth(ym))}`;
const hm = (t) => {
  const [h, m] = String(t || '0:0').split(':').map(Number);
  return `${h || 0}:${pad2(m || 0)}`;
};
const normTime = (value, fallback = '09:00') => {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})/);
  if (!match) return fallback;
  const h = Math.min(23, Number(match[1]));
  const m = Math.min(59, Number(match[2]));
  return `${pad2(h)}:${pad2(m)}`;
};
const hoursNum = (value) => {
  const h = Math.round((Number(value) || 0) * 10) / 10;
  return String(h).replace('.', ',');
};
const monthTitle = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};
const dateLabel = (iso) => {
  const d = parseDay(iso);
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
};
const weekday = (iso) => DOW[parseDay(iso).getDay()];

function relativeDate(iso) {
  const today = todayISO();
  if (iso === today) return 'Сегодня';
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (iso === isoDate(y)) return 'Вчера';
  return `${dateLabel(iso)}, ${weekday(iso)}`;
}

const toMin = (t) => {
  const [h, m] = String(t || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

function fmtHMS(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

function fmtH(hours) {
  const totalMin = Math.round((Number(hours) || 0) * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (!h) return m ? `${m} м` : '0 ч';
  if (!m) return `${h} ч`;
  return `${h} ч ${pad2(m)} м`;
}

function fmtHShort(hours) {
  const h = Number(hours) || 0;
  if (!h) return '0 ч';
  return `${h.toFixed(h >= 10 ? 0 : 1).replace('.', ',')} ч`;
}

function fmtDateTime(iso) {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const money = (value) => `${nf.format(Math.round(Number(value) || 0))}\u00A0${state.settings.currency}`;

function compact(value) {
  const n = Math.round(Number(value) || 0);
  if (!n) return '';
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace('.', ',')}м`;
  if (n >= 100000) return `${Math.round(n / 1000)}к`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',')}к`;
  return String(n);
}

/** Русские склонения: plural(3, ['снимок', 'снимка', 'снимков']) */
function plural(n, forms) {
  const abs = Math.abs(Number(n) || 0);
  const tail100 = abs % 100;
  const tail10 = abs % 10;
  if (tail100 > 10 && tail100 < 20) return forms[2];
  if (tail10 > 1 && tail10 < 5) return forms[1];
  if (tail10 === 1) return forms[0];
  return forms[2];
}

const shotsWord = (n) => plural(n, ['снимок', 'снимка', 'снимков']);
const shiftsWord = (n) => plural(n, ['смена', 'смены', 'смен']);
const ordersWord = (n) => plural(n, ['заказ', 'заказа', 'заказов']);
const daysWord = (n) => plural(n, ['день', 'дня', 'дней']);

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Доброй ночи';
  if (h < 12) return 'Доброе утро';
  if (h < 18) return 'Добрый день';
  return 'Добрый вечер';
}

/* ---------- состояние ---------- */

const STORAGE_KEY = BUILD_MODE === 'assistant' ? 'dentpulse.assistant.v1' : 'dentpulse.v1';

const DEFAULT_PRESETS = [
  { id: 'p1', name: 'Хирургический шаблон', price: 1500 },
  { id: 'p2', name: 'Навигационный шаблон', price: 2200 },
  { id: 'p3', name: 'Шаблон под имплант', price: 1800 },
  { id: 'p4', name: 'Каппа / ретейнер', price: 900 },
];

function defaultSettings() {
  return {
    userName: '',
    currency: '₽',
    hourlyRate: 450,
    priceKlt: 250,
    priceRvg: 150,
    goalHours: 160,
    goalMoney: 60000,
    theme: 'dark',
    accent: 'mint',
    winterMode: 'auto',
    role: 'assistant',
    usualStart: '09:00',
    presets: DEFAULT_PRESETS.map((p) => ({ ...p })),
    onboarded: BUILD_MODE === 'assistant',
  };
}

function defaultState() {
  return {
    v: 1,
    settings: defaultSettings(),
    shifts: [],
    shots: [],
    orders: [],
    activeShift: null,
  };
}

function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;

  const next = { ...base, ...raw };
  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  next.settings = { ...base.settings, ...rawSettings };
  // Старые установки (без роли) принадлежат технику — шаблоны остаются видимыми.
  if (!rawSettings.role) next.settings.role = 'both';
  if (!['assistant', 'both'].includes(next.settings.role)) next.settings.role = 'assistant';
  if (BUILD_MODE === 'assistant') {
    next.settings.role = 'assistant';
    next.settings.onboarded = true;
  }
  next.settings.hourlyRate = Math.max(0, Number(next.settings.hourlyRate) || 0);
  next.settings.priceKlt = Math.max(0, Number(next.settings.priceKlt) || 0);
  next.settings.priceRvg = Math.max(0, Number(next.settings.priceRvg) || 0);
  next.settings.goalHours = Math.max(1, Number(next.settings.goalHours) || 160);
  next.settings.goalMoney = Math.max(0, Number(next.settings.goalMoney) || 0);
  next.settings.currency = String(next.settings.currency || '₽').slice(0, 4);
  next.settings.usualStart = normTime(next.settings.usualStart, '09:00');
  if (!['auto', 'on', 'off'].includes(next.settings.winterMode)) next.settings.winterMode = 'auto';
  if (!Array.isArray(next.settings.presets) || !next.settings.presets.length) {
    next.settings.presets = DEFAULT_PRESETS.map((p) => ({ ...p }));
  } else {
    next.settings.presets = next.settings.presets
      .filter((p) => p && p.name)
      .map((p) => ({ id: p.id || uid(), name: String(p.name).slice(0, 60), price: Math.max(0, Number(p.price) || 0) }));
  }

  next.shifts = (Array.isArray(raw.shifts) ? raw.shifts : [])
    .filter((s) => s && /^\d{4}-\d{2}-\d{2}$/.test(s.date || '') && /^\d{1,2}:\d{2}$/.test(s.start || '') && /^\d{1,2}:\d{2}$/.test(s.end || ''))
    .map((s) => ({
      id: s.id || uid(),
      date: s.date,
      start: s.start,
      end: s.end,
      breakMin: Math.max(0, Number(s.breakMin) || 0),
      rate: Number.isFinite(Number(s.rate)) ? Number(s.rate) : null,
      note: String(s.note || '').slice(0, 140),
    }));

  next.shots = (Array.isArray(raw.shots) ? raw.shots : [])
    .filter((s) => s && (s.type === 'klt' || s.type === 'rvg') && !Number.isNaN(new Date(s.ts).getTime()))
    .map((s) => ({
      id: s.id || uid(),
      ts: s.ts,
      type: s.type,
      price: Math.max(0, Number(s.price) || 0),
      patient: String(s.patient || '').slice(0, 60),
    }));

  next.orders = (Array.isArray(raw.orders) ? raw.orders : [])
    .filter((o) => o && o.name)
    .map((o) => {
      const legacy = o.status;
      const stage = o.stage === 'work' || o.stage === 'done'
        ? o.stage
        : (legacy === 'done' || legacy === 'paid' ? 'done' : 'work');
      const paid = typeof o.paid === 'boolean' ? o.paid : legacy === 'paid';
      const createdAt = o.createdAt || new Date().toISOString();
      const paidAt = paid
        ? (o.paidAt && !Number.isNaN(new Date(o.paidAt).getTime()) ? o.paidAt : createdAt)
        : null;
      return {
        id: o.id || uid(),
        name: String(o.name).slice(0, 80),
        patient: String(o.patient || '').slice(0, 60),
        date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : todayISO(),
        qty: Math.max(1, Number(o.qty) || 1),
        price: Math.max(0, Number(o.price) || 0),
        stage,
        paid,
        paidAt,
        selfMade: Boolean(o.selfMade),
        note: String(o.note || '').slice(0, 160),
        createdAt,
      };
    });

  if (raw.activeShift && raw.activeShift.start && !Number.isNaN(new Date(raw.activeShift.start).getTime())) {
    next.activeShift = {
      start: raw.activeShift.start,
      rate: Number.isFinite(Number(raw.activeShift.rate)) ? Number(raw.activeShift.rate) : null,
      breaks: (Array.isArray(raw.activeShift.breaks) ? raw.activeShift.breaks : [])
        .filter((b) => b && b.start)
        .map((b) => ({ start: b.start, end: b.end || null })),
    };
  } else {
    next.activeShift = null;
  }

  return next;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return normalizeState(JSON.parse(raw));
  } catch (err) {
    console.warn('Не удалось прочитать данные', err);
    return null;
  }
}

let state = loadState() || defaultState();
const params = new URLSearchParams(location.search);
let demoMode = params.has('demo');

const ui = {
  view: 'overview',
  month: params.get('month') && /^\d{4}-\d{2}$/.test(params.get('month')) ? params.get('month') : currentYm(),
  filter: 'all',
  patient: '',
  reportFrom: startOfMonth(currentYm()),
  reportTo: endOfMonth(currentYm()),
};

const isTech = () => BUILD_MODE !== 'assistant' && state.settings.role === 'both';

function save() {
  if (demoMode) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error(err);
    toast('Не удалось сохранить данные: хранилище переполнено', 'err');
  }
}

/* ---------- расчёты ---------- */

function shiftHours(shift) {
  let mins = toMin(shift.end) - toMin(shift.start);
  if (mins < 0) mins += 24 * 60;
  if (mins === 0) mins = 0;
  mins -= Math.max(0, Number(shift.breakMin) || 0);
  return Math.max(0, mins / 60);
}

const shiftRate = (shift) => (Number.isFinite(Number(shift.rate)) && Number(shift.rate) >= 0 ? Number(shift.rate) : state.settings.hourlyRate);
const shiftMoney = (shift) => shiftHours(shift) * shiftRate(shift);

function activeElapsed(now = Date.now()) {
  const a = state.activeShift;
  if (!a) return 0;
  let ms = now - new Date(a.start).getTime();
  for (const b of a.breaks || []) {
    const bs = new Date(b.start).getTime();
    const be = b.end ? new Date(b.end).getTime() : now;
    ms -= Math.max(0, be - bs);
  }
  return Math.max(0, ms);
}

function isPaused() {
  return !!state.activeShift && (state.activeShift.breaks || []).some((b) => !b.end);
}

function activeBreakMs(now = Date.now()) {
  if (!state.activeShift) return 0;
  return (state.activeShift.breaks || []).reduce((sum, b) => {
    const bs = new Date(b.start).getTime();
    const be = b.end ? new Date(b.end).getTime() : now;
    return sum + Math.max(0, be - bs);
  }, 0);
}

function localDateOf(ts) {
  return isoDate(new Date(ts));
}

function monthStats(ym) {
  const out = {
    hours: 0, shiftMoney: 0, days: new Set(), shiftCount: 0,
    klt: 0, rvg: 0, shotMoney: 0, ordersMoney: 0, ordersCount: 0,
    workCount: 0, paidOrders: 0, unpaidCount: 0, assistantMoney: 0, totalMoney: 0,
  };

  for (const s of state.shifts) {
    if (ymOf(s.date) !== ym) continue;
    const h = shiftHours(s);
    out.hours += h;
    out.shiftMoney += h * shiftRate(s);
    out.shiftCount += 1;
    out.days.add(s.date);
  }

  if (state.activeShift && ym === currentYm()) {
    const h = activeElapsed() / 3600000;
    out.hours += h;
    out.shiftMoney += h * (Number(state.activeShift.rate) || state.settings.hourlyRate);
    out.days.add(todayISO());
    out.shiftCount += 1;
  }

  for (const s of state.shots) {
    if (ymOf(localDateOf(s.ts)) !== ym) continue;
    if (s.type === 'klt') out.klt += 1;
    else out.rvg += 1;
    out.shotMoney += s.price;
  }

  if (isTech()) {
    for (const o of state.orders) {
      if (o.stage === 'work' && ymOf(o.date) === ym) out.workCount += 1;
      if (o.stage === 'done' && ymOf(o.date) === ym) out.ordersCount += 1;
      if (o.paid && o.paidAt && ymOf(localDateOf(o.paidAt)) === ym) {
        out.ordersMoney += o.qty * o.price;
        out.paidOrders += 1;
      }
      if (o.stage === 'done' && !o.paid) out.unpaidCount += 1;
    }
  }

  out.assistantMoney = out.shiftMoney + out.shotMoney;
  out.totalMoney = out.assistantMoney + out.ordersMoney;
  return out;
}

function yearStats(year) {
  const out = {
    year,
    hours: 0, shiftMoney: 0, shotMoney: 0, ordersMoney: 0, totalMoney: 0,
    shiftCount: 0, klt: 0, rvg: 0, shotCount: 0,
    orderCount: 0, selfMadeCount: 0, days: new Set(),
    months: Array.from({ length: 12 }, () => ({ hours: 0, money: 0 })),
    longestShift: null, longestStreak: 0,
    bestDay: null, bestMonth: null, favoriteTemplate: null,
  };
  const dates = new Set();

  for (const s of state.shifts) {
    if (!String(s.date || '').startsWith(`${year}-`)) continue;
    const h = shiftHours(s);
    const rate = shiftRate(s);
    out.hours += h;
    out.shiftMoney += h * rate;
    out.shiftCount += 1;
    out.days.add(s.date);
    dates.add(s.date);
    const mi = Number(s.date.slice(5, 7)) - 1;
    out.months[mi].hours += h;
    out.months[mi].money += h * rate;
    if (!out.longestShift || h > out.longestShift.hours) out.longestShift = { hours: h, date: s.date };
  }

  if (state.activeShift) {
    const started = new Date(state.activeShift.start);
    if (started.getFullYear() === year) {
      const h = activeElapsed() / 3600000;
      const rate = Number(state.activeShift.rate) || state.settings.hourlyRate;
      out.hours += h;
      out.shiftMoney += h * rate;
      out.shiftCount += 1;
      out.days.add(todayISO());
      dates.add(todayISO());
      const mi = started.getMonth();
      out.months[mi].hours += h;
      out.months[mi].money += h * rate;
    }
  }

  for (const s of state.shots) {
    const d = new Date(s.ts);
    if (Number.isNaN(d.getTime()) || d.getFullYear() !== year) continue;
    if (s.type === 'klt') out.klt += 1; else out.rvg += 1;
    const price = Number(s.price) || 0;
    out.shotMoney += price;
    out.months[d.getMonth()].money += price;
  }
  out.shotCount = out.klt + out.rvg;

  if (isTech()) {
    const counts = new Map();
    for (const o of state.orders) {
      if (!String(o.date || '').startsWith(`${year}-`)) continue;
      out.orderCount += 1;
      if (o.selfMade) out.selfMadeCount += 1;
      counts.set(o.name, (counts.get(o.name) || 0) + 1);
      if (o.paid && o.paidAt && localDateOf(o.paidAt).startsWith(`${year}-`)) {
        const amount = (Number(o.qty) || 1) * (Number(o.price) || 0);
        out.ordersMoney += amount;
        const mi = Number(localDateOf(o.paidAt).slice(5, 7)) - 1;
        out.months[mi].money += amount;
      }
    }
    for (const [name, count] of counts) {
      if (!out.favoriteTemplate || count > out.favoriteTemplate.count) out.favoriteTemplate = { name, count };
    }
  }

  out.totalMoney = out.shiftMoney + out.shotMoney + out.ordersMoney;

  let bestMonthIndex = -1;
  for (let i = 0; i < 12; i += 1) {
    if (out.months[i].hours > 0 && (bestMonthIndex < 0 || out.months[i].hours > out.months[bestMonthIndex].hours)) bestMonthIndex = i;
  }
  if (bestMonthIndex >= 0) out.bestMonth = { index: bestMonthIndex, label: MONTHS[bestMonthIndex], ...out.months[bestMonthIndex] };

  let currentStreak = 0;
  let previous = null;
  for (const iso of [...dates].sort()) {
    const day = parseDay(iso).getTime();
    currentStreak = previous !== null && day - previous === 86400000 ? currentStreak + 1 : 1;
    if (currentStreak > out.longestStreak) out.longestStreak = currentStreak;
    previous = day;
  }

  for (let d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    const iso = isoDate(d);
    const ds = dayStats(iso);
    if (ds.earnings > 0 && (!out.bestDay || ds.earnings > out.bestDay.earnings)) out.bestDay = { iso, earnings: ds.earnings };
  }

  return out;
}

function dayStats(iso) {
  const out = { hours: 0, shiftMoney: 0, shotMoney: 0, ordersMoney: 0, earnings: 0, klt: 0, rvg: 0, shifts: [], shots: [], orders: [] };

  for (const s of state.shifts) {
    if (s.date !== iso) continue;
    const h = shiftHours(s);
    out.hours += h;
    out.shiftMoney += h * shiftRate(s);
    out.shifts.push(s);
  }

  if (state.activeShift && iso === todayISO()) {
    const h = activeElapsed() / 3600000;
    out.hours += h;
    out.shiftMoney += h * (Number(state.activeShift.rate) || state.settings.hourlyRate);
  }

  for (const s of state.shots) {
    if (localDateOf(s.ts) !== iso) continue;
    out.shots.push(s);
    if (s.type === 'klt') out.klt += 1;
    else out.rvg += 1;
    out.shotMoney += s.price;
  }

  if (isTech()) {
    for (const o of state.orders) {
      if (o.date === iso) out.orders.push(o);
      if (o.paid && o.paidAt && localDateOf(o.paidAt) === iso) out.ordersMoney += o.qty * o.price;
    }
  }

  out.earnings = out.shiftMoney + out.shotMoney + out.ordersMoney;
  out.shifts.sort((a, b) => toMin(a.start) - toMin(b.start));
  out.shots.sort((a, b) => new Date(b.ts) - new Date(a.ts));
  return out;
}

function streak() {
  const worked = new Set(state.shifts.map((s) => s.date));
  if (state.activeShift) worked.add(todayISO());
  let n = 0;
  const cursor = new Date();
  for (let i = 0; i < 400; i += 1) {
    const iso = isoDate(cursor);
    if (worked.has(iso)) {
      n += 1;
    } else if (i > 0) {
      break;
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return n;
}

function last7() {
  const days = [];
  const cursor = new Date();
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(cursor);
    d.setDate(d.getDate() - i);
    const iso = isoDate(d);
    const st = dayStats(iso);
    days.push({ iso, dow: DOW[d.getDay()], money: st.earnings, hours: st.hours });
  }
  return days;
}

function unpaidTotal() {
  if (!isTech()) return 0;
  return state.orders.filter((o) => o.stage === 'done' && !o.paid).reduce((sum, o) => sum + o.qty * o.price, 0);
}

function unpaidCount() {
  if (!isTech()) return 0;
  return state.orders.filter((o) => o.stage === 'done' && !o.paid).length;
}

function shiftMonth(delta) {
  const [y, m] = ui.month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  ui.month = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

/* ---------- инициализация ---------- */

const NAV = [
  { id: 'overview', label: 'Обзор', icon: 'home' },
  { id: 'shift', label: 'Смена', icon: 'clock' },
  { id: 'shots', label: 'Снимки', icon: 'scan' },
  { id: 'templates', label: 'Шаблоны', icon: 'printer' },
  { id: 'report', label: 'Отчёт', icon: 'report' },
];

const SETTINGS_ITEM = { id: 'settings', label: 'Настройки', icon: 'settings' };

function navItems() {
  return NAV.filter((n) => n.id !== 'templates' || isTech());
}

function canView(id) {
  return id === 'settings' || id === 'year' || navItems().some((n) => n.id === id);
}

const view = $('#view');

function applyTheme() {
  const st = state.settings;
  const winter = winterActive();
  document.documentElement.dataset.theme = st.theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.accent = st.accent || 'mint';
  document.documentElement.dataset.winter = winter ? '1' : '0';
  const meta = $('#metaTheme');
  if (meta) meta.setAttribute('content', st.theme === 'light' ? '#eef2f9' : (winter ? '#07101e' : '#060910'));
}

function navMarkup(kind) {
  const cls = kind === 'rail' ? 'rail-link' : 'tab';
  const items = kind === 'rail' ? [...navItems(), SETTINGS_ITEM] : navItems();
  return items.map((n) => `
    <button class="${cls} ${n.id === ui.view ? 'is-active' : ''} ${n.id === 'settings' ? 'rail-settings' : ''}" data-act="nav" data-view="${n.id}"${n.id === ui.view ? ' aria-current="page"' : ''}>
      <svg class="ic"><use href="#i-${n.icon}"></use></svg><span>${n.label}</span>
    </button>`).join('');
}

function updateChrome() {
  document.body.dataset.view = ui.view;
  const rail = $('#railNav');
  const tabbar = $('#tabbar');
  if (rail) rail.innerHTML = navMarkup('rail');
  if (tabbar) {
    tabbar.style.setProperty('--tab-count', String(navItems().length));
    tabbar.innerHTML = navMarkup('tab');
  }

  const label = $('#monthLabel');
  if (label) label.textContent = monthTitle(ui.month);

  const todayLabel = $('#todayLabel');
  if (todayLabel) todayLabel.textContent = `${new Date().getDate()} ${MONTHS_GEN[new Date().getMonth()]}, ${weekday(todayISO())}`;

  const demoBadge = $('#demoBadge');
  if (demoBadge) demoBadge.hidden = !demoMode;

  const mini = $('#railMini');
  if (mini) {
    const m = monthStats(ui.month);
    const goal = state.settings.goalMoney || 1;
    mini.innerHTML = `
      <div class="rail-mini-label">${monthTitle(ui.month)}</div>
      <div class="rail-mini-money">${money(m.totalMoney)}</div>
      <div class="rail-mini-bar"><i style="width:${Math.round(clamp(m.totalMoney / goal) * 100)}%"></i></div>
      <div class="rail-mini-sub"><span>${fmtH(m.hours)}</span><b>${Math.round(clamp(m.totalMoney / goal) * 100)}% цели</b></div>`;
  }
}

function render(animate = false) {
  if (!canView(ui.view)) ui.view = 'overview';
  updateChrome();
  const renderer = VIEWS[ui.view] || VIEWS.overview;
  view.innerHTML = renderer();
  if (animate) {
    view.classList.remove('view-enter');
    void view.offsetWidth;
    view.classList.add('view-enter');
    window.clearTimeout(render._t);
    render._t = window.setTimeout(() => view.classList.remove('view-enter'), 750);
  }
}

function tick() {
  const nowTime = fmtDateTime(new Date().toISOString());
  $$('[data-now-time]').forEach((el) => { el.textContent = nowTime; });
  if (!state.activeShift) return;
  const ms = activeElapsed();
  $$('[data-live-timer]').forEach((el) => { el.textContent = fmtHMS(ms); });
  const today = dayStats(todayISO());
  const dailyGoal = Math.max(1, Math.round((state.settings.goalHours || 160) / 20));
  $$('[data-live-today-hours]').forEach((el) => { el.textContent = fmtH(today.hours); });
  $$('[data-live-today-bar]').forEach((el) => { el.style.width = `${Math.round(clamp(today.hours / dailyGoal) * 100)}%`; });
  $$('[data-live-today-note]').forEach((el) => { el.innerHTML = todayGoalNote(today.hours, dailyGoal); });
  $$('[data-live-today-money]').forEach((el) => { el.textContent = money(today.earnings); });
  const shiftEarn = (ms / 3600000) * (Number(state.activeShift.rate) || state.settings.hourlyRate);
  $$('[data-live-shift-money]').forEach((el) => { el.textContent = money(shiftEarn); });
  $$('[data-live-break]').forEach((el) => { el.textContent = fmtHMS(activeBreakMs()); });
}

/* ---------- компоненты ---------- */

function ring(pct, value, label) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamp(pct));
  return `<div class="ring-wrap">
    <svg class="ring-svg" viewBox="0 0 120 120" aria-hidden="true">
      <circle class="ring-track" cx="60" cy="60" r="${r}"></circle>
      <circle class="ring-bar" cx="60" cy="60" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>
    </svg>
    <div class="ring-center"><span class="ring-value">${value}</span><span class="ring-label">${label}</span></div>
  </div>`;
}

function statCard({ label, value, sub = '', icon = 'spark', color = 'var(--accent)', bar = null, note = '', snow = false }) {
  return `<article class="panel stat" style="--stat-color:${color}">
    ${snow ? snowcapMarkup('small') : ''}
    <div class="stat-top">
      <div class="stat-label">${label}</div>
      <div class="stat-ico"><svg class="ic"><use href="#i-${icon}"></use></svg></div>
    </div>
    <div class="stat-value">${value}</div>
    ${sub ? `<div class="stat-sub">${sub}</div>` : ''}
    ${bar === null ? '' : `<div class="stat-bar"><i style="width:${Math.round(clamp(bar) * 100)}%"></i></div>`}
    ${note}
  </article>`;
}

/* ---------- экран: обзор ---------- */

function heroSub() {
  const a = state.activeShift;
  if (!a) {
    const t = dayStats(todayISO());
    if (t.earnings > 0) return `Сегодня уже <b>${money(t.earnings)}</b> — записи сохраняются автоматически.`;
    return isTech()
      ? 'Новый день — новые снимки и шаблоны. Начните смену или добавьте первую запись.'
      : 'Новый день — новые снимки. Начните смену или добавьте первую запись.';
  }
  if (isPaused()) {
    return `Перерыв с <b>${fmtDateTime(a.breaks.find((b) => !b.end).start)}</b>. Таймер остановлен — можно выдохнуть.`;
  }
  return `Смена началась в <b>${fmtDateTime(a.start)}</b>. Таймер идёт, заработок считается сам.`;
}

function todayGoalNote(hours, goal) {
  const left = Math.max(0, goal - hours);
  if (left <= 0.02) return `цель ${goal} ч выполнена`;
  return `из ${goal} ч · осталось <b>${fmtH(left)}</b>`;
}

function winterActive() {
  const mode = state.settings.winterMode || 'auto';
  if (mode === 'off') return false;
  if (mode === 'on') return true;
  const now = new Date();
  return now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 15);
}

function winterCountdown() {
  const now = new Date();
  if (now.getMonth() === 0) return '<span class="winter-count"><i>❄</i> С Новым годом!</span>';
  if (now.getMonth() !== 11) return '';
  const days = Math.max(0, Math.ceil((new Date(now.getFullYear() + 1, 0, 1) - now) / 86400000));
  return `<span class="winter-count"><i>❄</i> До Нового года ${days} ${daysWord(days)}</span>`;
}

function snowcapMarkup(kind = 'small') {
  return `<svg class="snowcap ${kind === 'hero' ? 'snowcap-hero' : 'snowcap-small'}" viewBox="0 0 320 22" preserveAspectRatio="xMidYMin meet" aria-hidden="true"><use href="#snowdrift"></use></svg>`;
}

function santaToothSvg() {
  return `<svg viewBox="0 0 64 70" aria-hidden="true">
    <path d="M21 27c-4 6-4 16-2 24 2 9 4 15 8 15 4 0 4-12 8-12s4 12 8 12c4 0 6-6 8-15 2-8 2-18-2-24-5-5-23-5-28 0z" fill="#f5fbff"/>
    <path d="M21 27c-4 6-4 16-2 24 2 9 4 15 8 15" fill="none" stroke="#d6eafc" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M19 24C20 10 36 5 45 10c6 3 8 9 6 17z" fill="#ee5366"/>
    <path d="M43 12c5 1 8 5 8 11" fill="none" stroke="#c9364d" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>
    <path d="M17 24c11-5 24-5 35 1l-1 7c-11-5-22-5-33-1z" fill="#fff" stroke="#dcecfc" stroke-width="1.2"/>
    <circle cx="50" cy="10" r="6" fill="#fff" stroke="#dcecfc" stroke-width="1.2"/>
    <circle cx="28" cy="40" r="1.9" fill="#1b2a44"/><circle cx="39" cy="40" r="1.9" fill="#1b2a44"/>
    <path d="M29.5 46.5Q33.5 50 37.5 46.5" fill="none" stroke="#1b2a44" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="25.5" cy="43" r="2" fill="#ffb6c6" opacity=".55"/><circle cx="41.5" cy="43" r="2" fill="#ffb6c6" opacity=".55"/>
  </svg>`;
}

function renderOverview() {
  const m = monthStats(ui.month);
  const t = dayStats(todayISO());
  const a = state.activeShift;
  const paused = isPaused();
  const name = (state.settings.userName || '').trim();
  const st = state.settings;
  const dailyGoal = Math.max(1, Math.round((st.goalHours || 160) / 20));
  const goalMoney = st.goalMoney || 1;
  const streakN = streak();
  const tech = isTech();
  const todayPct = Math.round(clamp(t.hours / dailyGoal) * 100);
  const winter = winterActive();
  const yearNow = new Date().getFullYear();
  const eyebrow = `<p class="eyebrow"><span class="dot-live ${!a ? 'is-idle' : paused ? 'is-paused' : ''}"></span>${a ? (paused ? 'Перерыв' : 'Смена идёт') : 'Смена не начата'} · ${dateLabel(todayISO())}</p>`;

  return `
  ${winter ? `<div class="snow-tile snow-tile-hero">${snowcapMarkup('hero')}` : ''}
  <section class="hero panel">
    <div class="hero-copy">
      <div class="hero-top">
        ${winter ? `<div class="winter-meta">${eyebrow}${winterCountdown()}</div>` : eyebrow}
        ${winter ? `<span class="tooth-mascot hero-mascot">${santaToothSvg()}</span>` : ''}
      </div>
      <h1 class="hero-title">${greeting()}${name ? `, ${esc(name)}` : ''} <span class="wave">👋</span></h1>
      <p class="hero-sub">${heroSub()}</p>
      <div class="hero-actions ${a ? '' : 'hero-actions-start'}">
        ${a ? `
          <button class="btn btn-primary" data-act="finish-shift"><svg class="ic ic-16"><use href="#i-stop"></use></svg>Завершить смену</button>
          <button class="btn btn-ghost" data-act="${paused ? 'resume-shift' : 'pause-shift'}"><svg class="ic ic-16"><use href="#i-${paused ? 'play' : 'pause'}"></use></svg>${paused ? 'Продолжить' : 'Перерыв'}</button>`
        : `<div class="start-cta-wrap">
            <button class="start-cta" data-act="start-shift"><span class="start-cta-icon"><svg class="ic ic-18"><use href="#i-play"></use></svg></span><span>Начать смену</span></button>
            <div class="start-cta-sub">Сейчас · <b data-now-time>${fmtDateTime(new Date().toISOString())}</b> · нажмите, и таймер пойдёт</div>
            <div class="start-options" role="group" aria-label="Время начала смены">
              <button class="start-option is-active" data-act="start-now">Сейчас</button>
              <button class="start-option" data-act="start-usual">С ${esc(st.usualStart || '09:00')}</button>
              <button class="start-option" data-act="open-start-time">Другое время</button>
            </div>
            <div class="start-extra"><button class="start-link" data-act="quick-add"><svg class="ic ic-14"><use href="#i-plus"></use></svg>${isTech() ? 'Записать снимок или заказ' : 'Записать снимок'}</button></div>
          </div>`}
      </div>
    </div>
  </section>
  ${winter ? '</div>' : ''}

  <section class="panel today-panel" aria-label="Сегодня">
    ${winter ? snowcapMarkup('small') : ''}
    <div class="today-head">
      <span class="today-cap">Сегодня</span>
      <span class="today-hours" data-live-today-hours>${fmtH(t.hours)}</span>
    </div>
    <div class="today-bar"><i data-live-today-bar style="width:${todayPct}%"></i></div>
    <div class="today-foot">
      <span data-live-today-note>${todayGoalNote(t.hours, dailyGoal)}</span>
      <span class="today-money"><b data-live-today-money>${money(t.earnings)}</b></span>
    </div>
    <div class="today-chips">
      ${streakN > 1 ? `<span class="chip"><svg class="ic ic-14"><use href="#i-flame"></use></svg><b>${streakN}</b> дн. подряд</span>` : ''}
      <span class="chip">${t.klt + t.rvg ? `${t.klt + t.rvg} ${shotsWord(t.klt + t.rvg)}` : 'без снимков'}</span>
      ${tech && t.orders.length ? `<span class="chip">${t.orders.length} ${ordersWord(t.orders.length)}</span>` : ''}
    </div>
  </section>

  ${winter ? `<div class="snow-tile snow-tile-teaser">${snowcapMarkup('small')}` : ''}
  <button type="button" class="panel year-teaser" data-act="open-year">
    <span class="year-ico">🎁</span>
    <span><span class="yt-title">Итоги ${yearNow} уже готовы</span><span class="yt-sub">Твой год в цифрах · открытка</span></span>
    <span class="yt-arrow"><svg class="ic"><use href="#i-arrow-right"></use></svg></span>
  </button>
  ${winter ? '</div>' : ''}

  <div class="stats-grid ${tech ? '' : 'columns-3'}">
    ${statCard({
      label: 'Часы за месяц',
      value: fmtH(m.hours),
      sub: `${m.days.size} ${shiftsWord(m.days.size)} · цель ${st.goalHours} ч`,
      icon: 'clock',
      color: 'var(--accent)',
      bar: m.hours / (st.goalHours || 1),
      snow: winter,
    })}
    ${statCard({
      label: 'Доход за месяц',
      value: `${nf.format(Math.round(m.totalMoney))} <small>${esc(st.currency)}</small>`,
      sub: tech ? `цель ${money(goalMoney)} · техника ${money(m.ordersMoney)}` : `цель ${money(goalMoney)}`,
      icon: 'wallet',
      color: 'var(--accent-2)',
      bar: m.totalMoney / goalMoney,
      snow: winter,
    })}
    ${statCard({
      label: 'Снимки',
      value: `${m.klt + m.rvg} <small>шт</small>`,
      sub: `КЛКТ <b>${m.klt}</b> · РВГ <b>${m.rvg}</b> · ${money(m.shotMoney)}`,
      icon: 'scan',
      color: 'var(--sky)',
      snow: winter,
    })}
    ${tech ? statCard({
      label: 'Техническая работа',
      value: `${nf.format(Math.round(m.ordersMoney))} <small>${esc(st.currency)}</small>`,
      sub: `${m.workCount} в работе · ждут оплаты ${money(unpaidTotal())}`,
      icon: 'printer',
      color: 'var(--warn)',
      snow: winter,
    }) : ''}
  </div>

  <div class="two-col">
    ${chartCard()}
    ${donutCard(m)}
  </div>

  <div class="two-col">
    ${calendarCard()}
    ${activityCard()}
  </div>`;
}

function chartCard() {
  const days = last7();
  const max = Math.max(...days.map((d) => d.money), 1);
  const sum = days.reduce((s, d) => s + d.money, 0);
  const avg = sum / days.length;

  if (!sum) {
    return `<section class="panel">
      <div class="panel-head">
        <h2 class="panel-title"><svg class="ic ic-18"><use href="#i-trend"></use></svg>Последние 7 дней</h2>
      </div>
      ${emptyState('trend', 'Пока нет данных', 'Начните смену или добавьте снимок — график появится здесь.')}
    </section>`;
  }

  return `<section class="panel">
    <div class="panel-head">
      <h2 class="panel-title"><svg class="ic ic-18"><use href="#i-trend"></use></svg>Последние 7 дней</h2>
      <span class="panel-note">${money(sum)}</span>
    </div>
    <div class="chart-bars">
      ${days.map((d) => {
        const h = Math.round((d.money / max) * 100);
        return `<div class="chart-col" title="${dateLabel(d.iso)}: ${money(d.money)}">
          <div class="chart-val">${d.money ? compact(d.money) : ''}</div>
          <div class="chart-bar-track">
            <i class="chart-bar ${d.money ? '' : 'is-empty'} ${d.iso === todayISO() ? 'is-today' : ''}" style="height:${Math.max(3, h)}%"></i>
          </div>
          <div class="chart-day ${d.iso === todayISO() ? 'is-today' : ''}">${d.dow}</div>
        </div>`;
      }).join('')}
    </div>
    <div class="chart-foot"><span>В среднем за день</span><b>${money(avg)}</b></div>
  </section>`;
}

function donutCard(m) {
  const tech = isTech();
  const total = m.totalMoney || 0;
  const p1 = total ? (m.shiftMoney / total) * 100 : 0;
  const p2 = total ? (m.shotMoney / total) * 100 : 0;

  return `<section class="panel">
    <div class="panel-head">
      <h2 class="panel-title"><svg class="ic ic-18"><use href="#i-coins"></use></svg>Структура дохода</h2>
      <span class="panel-note">${monthTitle(ui.month)}</span>
    </div>
    <div class="donut-wrap">
      <div class="donut" style="${total ? `--s1:${p1.toFixed(1)}; --s2:${p2.toFixed(1)}` : 'background: var(--panel-2); box-shadow: none;'}">
        <div class="donut-center">
          <span class="donut-total">${nf.format(Math.round(total))}</span>
          <span class="donut-cap">${esc(state.settings.currency)}</span>
        </div>
      </div>
      <div class="legend">
        ${legendRow('Смена', money(m.shiftMoney), 'var(--accent)')}
        ${legendRow('Снимки', money(m.shotMoney), 'var(--accent-2)')}
        ${tech ? legendRow('Шаблоны', money(m.ordersMoney), 'var(--sky)') : ''}
      </div>
    </div>
  </section>`;
}

function legendRow(name, value, color) {
  return `<div class="legend-row">
    <span class="legend-dot" style="background:${color}"></span>
    <span class="legend-name">${name}</span>
    <span class="legend-val">${value}</span>
  </div>`;
}

function calendarCard() {
  const ym = ui.month;
  const [y, mo] = ym.split('-').map(Number);
  const total = monthStats(ym);
  const count = daysInMonth(ym);
  const first = new Date(y, mo - 1, 1).getDay();
  const offset = (first + 6) % 7;
  const max = Math.max(...Array.from({ length: count }, (_, i) => dayStats(`${ym}-${pad2(i + 1)}`).earnings), 1);

  let cells = '';
  for (let i = 0; i < offset; i += 1) cells += '<div class="cal-cell is-empty"></div>';
  for (let d = 1; d <= count; d += 1) {
    const iso = `${ym}-${pad2(d)}`;
    const st = dayStats(iso);
    const lvl = st.earnings > 0 ? Math.max(1, Math.min(4, Math.ceil((st.earnings / max) * 4))) : 0;
    const future = iso > todayISO();
    cells += `<button class="cal-cell ${future ? 'is-future' : ''} ${iso === todayISO() ? 'is-today' : ''}" data-lvl="${lvl}" data-act="open-day" data-date="${iso}" aria-label="${dateLabel(iso)}: ${money(st.earnings)}">
      <span class="cal-day">${d}</span>
      ${st.earnings ? `<span class="cal-money">${compact(st.earnings)}</span>` : ''}
    </button>`;
  }

  return `<section class="panel calendar">
    <div class="panel-head">
      <h2 class="panel-title"><svg class="ic ic-18"><use href="#i-calendar"></use></svg>${monthTitle(ym)}</h2>
      <span class="panel-note">${money(total.totalMoney)}</span>
    </div>
    <div class="cal-grid">
      ${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((d) => `<span class="cal-dow">${d}</span>`).join('')}
      ${cells}
    </div>
    <div class="chart-foot">
      <span>Записей: ${total.shiftCount} ${shiftsWord(total.shiftCount)} · ${total.klt + total.rvg} ${shotsWord(total.klt + total.rvg)}</span>
      <span class="cal-legend">меньше <i style="--lv:1"></i><i style="--lv:2"></i><i style="--lv:3"></i><i style="--lv:4"></i> больше</span>
    </div>
  </section>`;
}

function buildActivity() {
  const events = [];

  for (const s of state.shifts) {
    events.push({
      ts: new Date(`${s.date}T${s.end}:00`).getTime(),
      type: 'shift',
      icon: 'clock',
      title: s.note || 'Рабочая смена',
      meta: `${relativeDate(s.date)} · ${s.start}–${s.end}`,
      amount: shiftMoney(s),
    });
  }

  const shotGroups = new Map();
  for (const s of state.shots) {
    const date = localDateOf(s.ts);
    const key = `${date}-${s.type}`;
    const g = shotGroups.get(key) || { date, type: s.type, count: 0, amount: 0, ts: 0 };
    g.count += 1;
    g.amount += s.price;
    g.ts = Math.max(g.ts, new Date(s.ts).getTime());
    shotGroups.set(key, g);
  }
  for (const g of shotGroups.values()) {
    events.push({
      ts: g.ts,
      type: g.type,
      icon: g.type === 'klt' ? 'scan' : 'camera',
      title: `${g.type === 'klt' ? 'КЛКТ' : 'Радиовизиография'} × ${g.count}`,
      meta: relativeDate(g.date),
      amount: g.amount,
    });
  }

  if (isTech()) {
    for (const o of state.orders) {
      const amount = o.qty * o.price;
      const paidTs = o.paid && o.paidAt ? new Date(o.paidAt).getTime() : 0;
      events.push({
        ts: paidTs || new Date(o.createdAt || `${o.date}T12:00:00`).getTime(),
        type: 'order',
        icon: 'printer',
        title: o.paid ? `Оплата · ${o.name}` : o.name,
        meta: o.paid
          ? `${relativeDate(localDateOf(o.paidAt))} · оплачено${o.stage === 'work' ? ' · в работе' : ''}`
          : `${relativeDate(o.date)} · ${o.stage === 'done' ? 'Напечатано · ждёт оплаты' : 'В работе'}`,
        amount,
        pending: !o.paid,
      });
    }
  }

  return events.sort((a, b) => b.ts - a.ts).slice(0, 7);
}

function activityCard() {
  const events = buildActivity();
  return `<section class="panel">
    <div class="panel-head">
      <h2 class="panel-title"><svg class="ic ic-18"><use href="#i-spark"></use></svg>Последние записи</h2>
    </div>
    ${events.length ? `<div class="activity">${events.map((e) => `
      <div class="act-row">
        <span class="act-ico t-${e.type}"><svg class="ic"><use href="#i-${e.icon}"></use></svg></span>
        <div class="act-body">
          <div class="act-title">${esc(e.title)}</div>
          <div class="act-meta">${esc(e.meta)}</div>
        </div>
        <span class="act-amt ${e.pending ? 'muted' : 'good'}">${e.pending ? '≈' : '+'}${money(e.amount)}</span>
      </div>`).join('')}</div>`
    : emptyState('spark', 'Пока пусто', 'Добавьте смену или первый снимок — записи появятся здесь.')}
  </section>`;
}

/* ---------- экран: смена ---------- */

function renderShift() {
  const m = monthStats(ui.month);
  const a = state.activeShift;
  const paused = isPaused();
  const list = state.shifts
    .filter((s) => ymOf(s.date) === ui.month)
    .sort((x, y) => (x.date === y.date ? toMin(y.start) - toMin(x.start) : y.date.localeCompare(x.date)));

  const avg = m.shiftCount ? m.hours / m.shiftCount : 0;

  return `
  <header class="page-head">
    <div>
      <p class="eyebrow">${monthTitle(ui.month)}</p>
      <h1>Смена</h1>
      <p class="page-sub">Таймер, часы и заработок по ставке ${money(state.settings.hourlyRate)}/ч</p>
    </div>
    <div class="page-actions">
      <button class="btn btn-ghost btn-sm" data-act="open-shift"><svg class="ic ic-16"><use href="#i-plus"></use></svg>Добавить вручную</button>
    </div>
  </header>

  ${liveShiftCard(a, paused)}

  <div class="stats-grid columns-3">
    ${statCard({ label: 'Часов за месяц', value: fmtH(m.hours), sub: `цель ${state.settings.goalHours} ч`, icon: 'clock', bar: m.hours / (state.settings.goalHours || 1) })}
    ${statCard({ label: 'Смен', value: `${m.shiftCount} <small>дн</small>`, sub: `${m.days.size} ${daysWord(m.days.size)} с записями`, icon: 'calendar', color: 'var(--sky)' })}
    ${statCard({ label: 'Средняя смена', value: fmtH(avg), sub: `${money(m.shiftMoney)} за месяц`, icon: 'trend', color: 'var(--accent-2)' })}
  </div>

  <section class="panel list-panel">
    <div class="panel-head">
      <h2 class="panel-title">Смены за месяц</h2>
      <span class="panel-note">${fmtH(m.hours)} · ${money(m.shiftMoney)}</span>
    </div>
    ${list.length ? list.map(shiftRow).join('') : emptyState('clock', 'Смен пока нет', 'Нажмите «Начать смену» или добавьте прошедшую вручную.')}
  </section>`;
}

function liveShiftCard(a, paused) {
  if (!a) {
    return `<section class="panel live-card">
      <div class="live-head"><span class="dot-live" style="background:var(--muted-2);box-shadow:none;animation:none"></span>Смена не начата</div>
      <div class="live-idle">
        <div class="live-idle-title">Готовы начать день?</div>
        <p class="live-idle-text">Нажмите «Начать смену» — таймер посчитает часы, перерывы и заработок автоматически.</p>
        <div class="live-hint"><svg class="ic ic-14"><use href="#i-wallet"></use></svg>Ставка <b>${money(state.settings.hourlyRate)}/ч</b></div>
        <button class="btn btn-primary" data-act="start-shift"><svg class="ic ic-16"><use href="#i-play"></use></svg>Начать смену</button>
      </div>
    </section>`;
  }

  const startedToday = localDateOf(a.start) === todayISO();
  const shiftEarn = (activeElapsed() / 3600000) * (Number(a.rate) || state.settings.hourlyRate);

  return `<section class="panel live-card is-active ${paused ? 'is-paused' : ''}">
    <div class="live-head">
      <span class="dot-live ${paused ? 'is-paused' : ''}"></span>${paused ? 'Перерыв' : 'Смена идёт'}
      ${startedToday ? '' : `<span class="pill pill-work" style="margin-left:auto">с ${dateLabel(localDateOf(a.start))}</span>`}
    </div>
    <div class="live-timer" data-live-timer>${fmtHMS(activeElapsed())}</div>
    <div class="live-meta">
      <span>Начало: <b>${fmtDateTime(a.start)}</b></span>
      <span>Перерыв: <b data-live-break>${fmtHMS(activeBreakMs())}</b></span>
      <span>Ставка: <b>${money(Number(a.rate) || state.settings.hourlyRate)}</b></span>
    </div>
    <div class="live-side">
      <div class="live-money"><span data-live-shift-money>${money(shiftEarn)}</span><small>заработано за смену</small></div>
      <div class="live-actions">
        <button class="btn btn-ghost btn-sm" data-act="${paused ? 'resume-shift' : 'pause-shift'}">
          <svg class="ic ic-16"><use href="#i-${paused ? 'play' : 'pause'}"></use></svg>${paused ? 'Продолжить' : 'Перерыв'}
        </button>
        <button class="btn btn-primary btn-sm" data-act="finish-shift"><svg class="ic ic-16"><use href="#i-stop"></use></svg>Завершить</button>
      </div>
    </div>
    <div class="live-hint" style="justify-content:space-between">
      <span><svg class="ic ic-14" style="display:inline;vertical-align:-2px"><use href="#i-info"></use></svg> Не забудьте завершить смену</span>
      <button class="link-btn" data-act="edit-active-start">Изменить начало</button>
    </div>
  </section>`;
}

function shiftRow(s) {
  const h = shiftHours(s);
  const d = parseDay(s.date);
  return `<div class="shift-row">
    <div class="shift-date"><div class="shift-num">${d.getDate()}</div><div class="shift-day">${DOW[d.getDay()]}</div></div>
    <div class="shift-body">
      <div class="shift-time">${s.start}–${s.end}</div>
      <div class="shift-sub">${s.note ? `${esc(s.note)} · ` : ''}${s.breakMin ? `перерыв ${s.breakMin} м` : 'без перерыва'} · ${money(shiftRate(s))}/ч</div>
    </div>
    <div class="shift-right">
      <div class="shift-hours">${fmtH(h)}</div>
      <div class="shift-money">${money(shiftMoney(s))}</div>
    </div>
    <div class="row-actions">
      <button class="icon-mini" data-act="edit-shift" data-id="${s.id}" aria-label="Изменить смену"><svg class="ic"><use href="#i-pencil"></use></svg></button>
      <button class="icon-mini danger" data-act="delete-shift" data-id="${s.id}" aria-label="Удалить смену"><svg class="ic"><use href="#i-trash"></use></svg></button>
    </div>
  </div>`;
}

/* ---------- экран: снимки ---------- */

function renderShots() {
  const m = monthStats(ui.month);
  const t = dayStats(todayISO());
  const todayShots = t.shots;
  const kltMoney = state.shots.filter((s) => s.type === 'klt' && ymOf(localDateOf(s.ts)) === ui.month).reduce((sum, s) => sum + s.price, 0);
  const rvgMoney = state.shots.filter((s) => s.type === 'rvg' && ymOf(localDateOf(s.ts)) === ui.month).reduce((sum, s) => sum + s.price, 0);

  return `
  <header class="page-head">
    <div>
      <p class="eyebrow">${monthTitle(ui.month)}</p>
      <h1>Снимки</h1>
      <p class="page-sub">Один тап — один снимок. Фамилия попадёт в отчёт.</p>
    </div>
    <div class="page-actions">
      <button class="btn btn-ghost btn-sm" data-act="undo-shot"><svg class="ic ic-16"><use href="#i-undo"></use></svg>Отменить</button>
    </div>
  </header>

  <section class="panel patient-panel">
    <div class="patient-row">
      <span class="patient-ico"><svg class="ic"><use href="#i-user"></use></svg></span>
      <input id="patientInput" name="patient" value="${esc(ui.patient)}" placeholder="Фамилия пациента" maxlength="60" autocomplete="off" autocapitalize="words" aria-label="Фамилия пациента">
      <button class="patient-clear" data-act="clear-patient" aria-label="Очистить фамилию" ${ui.patient.trim() ? '' : 'hidden'}><svg class="ic"><use href="#i-close"></use></svg></button>
    </div>
    <p class="patient-hint">Введите фамилию — она попадёт в снимок и в <b>отчёт</b>. Можно оставить пустым.</p>
  </section>

  <div class="shot-grid">
    ${shotCard('klt', 'КЛКТ', 'Конусно-лучевая томография', t.klt, m.klt, kltMoney, state.settings.priceKlt, 'scan')}
    ${shotCard('rvg', 'Радиовизиография', 'Прицельный снимок (РВГ)', t.rvg, m.rvg, rvgMoney, state.settings.priceRvg, 'camera')}
  </div>

  <div class="stats-grid columns-3">
    ${statCard({ label: 'Снимков сегодня', value: `${t.klt + t.rvg} <small>шт</small>`, sub: `${money(t.shotMoney)} за день`, icon: 'scan' })}
    ${statCard({ label: 'Снимков за месяц', value: `${m.klt + m.rvg} <small>шт</small>`, sub: `КЛКТ ${m.klt} · РВГ ${m.rvg}`, icon: 'calendar', color: 'var(--sky)' })}
    ${statCard({ label: 'Заработок на снимках', value: `${nf.format(Math.round(m.shotMoney))} <small>${esc(state.settings.currency)}</small>`, sub: `в среднем ${money(m.shotMoney / Math.max(1, m.days.size))} в день`, icon: 'wallet', color: 'var(--accent-2)' })}
  </div>

  <div class="two-col even">
    <section class="panel">
      <div class="panel-head">
        <h2 class="panel-title">Журнал за сегодня</h2>
        <span class="panel-note">${todayShots.length} шт</span>
      </div>
      ${todayShots.length ? `<div class="log-list">${todayShots.map((s) => `
        <div class="log-row">
          <span class="log-time">${fmtDateTime(s.ts)}</span>
          <span class="log-badge t-${s.type}"><svg class="ic"><use href="#i-${s.type === 'klt' ? 'scan' : 'camera'}"></use></svg></span>
          <span class="log-name">${s.type === 'klt' ? 'КЛКТ' : 'РВГ'}<span class="log-patient">${s.patient ? `· ${esc(s.patient)}` : '· без фамилии'}</span></span>
          <span class="log-amt">+${money(s.price)}</span>
          <button class="icon-mini" data-act="edit-shot" data-id="${s.id}" aria-label="Изменить снимок"><svg class="ic"><use href="#i-pencil"></use></svg></button>
          <button class="icon-mini danger" data-act="delete-shot" data-id="${s.id}" aria-label="Удалить снимок"><svg class="ic"><use href="#i-trash"></use></svg></button>
        </div>`).join('')}</div>`
      : emptyState('camera', 'Сегодня ещё нет снимков', 'Введите фамилию и нажмите на большую кнопку выше — запись появится мгновенно.')}
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2 class="panel-title">За месяц</h2>
        <span class="panel-note">${money(m.shotMoney)}</span>
      </div>
      <div class="shot-breakdown">
        ${bdRow('КЛКТ', m.klt, kltMoney, m.shotMoney, 'var(--accent)')}
        ${bdRow('Радиовизиография', m.rvg, rvgMoney, m.shotMoney, 'var(--accent-2)')}
      </div>
      <div class="chart-foot"><span>Всего снимков</span><b>${m.klt + m.rvg} шт · ${money(m.shotMoney)}</b></div>
    </section>
  </div>`;
}

function shotCard(type, title, desc, todayCount, monthCount, monthMoney, price, icon) {
  return `<article class="panel shot-card ${type === 'rvg' ? 'shot-rvg' : ''}">
    <div class="shot-top">
      <span class="shot-ico"><svg class="ic"><use href="#i-${icon}"></use></svg></span>
      <span class="shot-price">${money(price)} / снимок</span>
    </div>
    <h3 class="shot-title">${title}</h3>
    <p class="shot-desc">${desc}</p>
    <div class="shot-body">
      <div class="shot-count" data-shot-wrap="${type}"><b data-shot-count="${type}">${todayCount}</b><span>сегодня</span></div>
      <div class="shot-month"><b>${monthCount}</b>за месяц · ${money(monthMoney)}</div>
    </div>
    <button class="shot-add" data-act="shot-add" data-type="${type}">
      <svg class="ic ic-18"><use href="#i-plus"></use></svg>Добавить снимок
    </button>
  </article>`;
}

function bdRow(name, count, amount, total, color) {
  const pct = total ? (amount / total) * 100 : 0;
  return `<div class="bd-row">
    <span class="bd-name"><span class="bd-dot" style="background:${color}"></span>${name} · ${count}</span>
    <span class="bd-val">${money(amount)}</span>
    <span class="bd-track"><i style="width:${pct}%;background:${color}"></i></span>
  </div>`;
}

/* ---------- экран: шаблоны ---------- */

const STAGES = {
  work: { label: 'В работе', cls: 'work' },
  done: { label: 'Напечатано', cls: 'done' },
};

const stageLabel = (stage) => (STAGES[stage] || STAGES.work).label;

function orderPaidWhen(o) {
  if (!o.paidAt) return 'Оплачено';
  const d = new Date(o.paidAt);
  return `Оплачено ${pad2(d.getDate())}.${pad2(d.getMonth() + 1)} в ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function renderTemplates() {
  const m = monthStats(ui.month);
  const rank = (o) => (o.stage === 'work' ? 0 : o.paid ? 2 : 1);
  const all = [...state.orders].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || ''));
  });
  const filter = ui.filter;
  const predicates = {
    all: () => true,
    work: (o) => o.stage === 'work',
    done: (o) => o.stage === 'done',
    unpaid: (o) => o.stage === 'done' && !o.paid,
    paid: (o) => o.paid,
  };
  const filtered = all.filter(predicates[filter] || predicates.all);
  const counts = {
    all: all.length,
    work: all.filter(predicates.work).length,
    done: all.filter(predicates.done).length,
    unpaid: all.filter(predicates.unpaid).length,
    paid: all.filter(predicates.paid).length,
  };
  const selfOrders = state.orders.filter((o) => o.selfMade && ymOf(o.date) === ui.month);
  const selfTotal = selfOrders.reduce((sum, o) => sum + o.qty * o.price, 0);

  return `
  <header class="page-head">
    <div>
      <p class="eyebrow">Зуботехническая работа</p>
      <h1>Шаблоны</h1>
      <p class="page-sub">Печать, моделирование и оплата — статусы заказов</p>
    </div>
    <div class="page-actions">
      <button class="btn btn-primary btn-sm" data-act="open-order"><svg class="ic ic-16"><use href="#i-plus"></use></svg>Новый заказ</button>
    </div>
  </header>

  <div class="stats-grid">
    ${statCard({ label: 'В работе', value: `${counts.work} <small>${ordersWord(counts.work)}</small>`, sub: 'ещё нужно напечатать', icon: 'printer', color: 'var(--warn)' })}
    ${statCard({ label: 'Напечатано', value: `${counts.done} <small>${ordersWord(counts.done)}</small>`, sub: `ждут оплаты ${money(unpaidTotal())}`, icon: 'check', color: 'var(--sky)' })}
    ${statCard({ label: 'Оплачено за месяц', value: `${m.paidOrders} <small>${ordersWord(m.paidOrders)}</small>`, sub: 'по дате оплаты', icon: 'wallet', color: 'var(--good)' })}
    ${statCard({ label: 'Получено за месяц', value: `${nf.format(Math.round(m.ordersMoney))} <small>${esc(state.settings.currency)}</small>`, sub: `${m.paidOrders} ${ordersWord(m.paidOrders)} оплачено`, icon: 'trend', color: 'var(--good)' })}
  </div>

  <div class="filters">
    ${filterBtn('all', 'Все', counts.all)}
    ${filterBtn('work', 'В работе', counts.work)}
    ${filterBtn('done', 'Напечатано', counts.done)}
    ${filterBtn('unpaid', 'Ждут оплаты', counts.unpaid)}
    ${filterBtn('paid', 'Оплачено', counts.paid)}
  </div>

  ${selfOrders.length ? `<div class="self-summary">
    <span><svg class="ic ic-16"><use href="#i-spark"></use></svg>Смоделировал и напечатал сам · ${monthTitle(ui.month)}</span>
    <b>${selfOrders.length} ${ordersWord(selfOrders.length)} · ${money(selfTotal)}</b>
  </div>` : ''}

  <div class="order-list">
    ${filtered.length ? filtered.map(orderCard).join('') : emptyState('printer', filter === 'all' ? 'Заказов пока нет' : 'Здесь пусто', filter === 'all' ? 'Добавьте первый заказ на печать — и он появится в списке.' : 'В этой категории пока нет заказов.')}
  </div>`;
}

function filterBtn(id, label, count) {
  return `<button class="filter-btn ${ui.filter === id ? 'is-active' : ''}" data-act="filter" data-filter="${id}">${label}<span class="cnt">${count}</span></button>`;
}

function orderCard(o) {
  const total = o.qty * o.price;
  return `<article class="order-card s-${STAGES[o.stage] ? o.stage : 'work'} ${o.paid ? 's-paid' : ''}" data-order="${o.id}">
    <div class="order-top">
      <span class="order-ico"><svg class="ic"><use href="#i-printer"></use></svg></span>
      <div class="order-body">
        <div class="order-name">${esc(o.name)}${o.paid ? ' <span class="pill pill-paid">Оплачено</span>' : ''}</div>
        <div class="order-meta">${o.patient ? `${esc(o.patient)} · ` : ''}${dateLabel(o.date)} · ${o.qty} × ${money(o.price)}</div>
      </div>
      <div class="order-sum">${money(total)}</div>
    </div>
    ${o.selfMade ? `<div class="order-self"><svg class="ic ic-14"><use href="#i-spark"></use></svg>Смоделировал и напечатал сам</div>` : ''}
    <div class="order-stage-row">
      <span class="order-label">Этап работы</span>
      <div class="order-stage-seg">
        <button class="${o.stage === 'work' ? 'is-active' : ''}" data-act="order-stage" data-id="${o.id}" data-stage="work">В работе</button>
        <button class="${o.stage === 'done' ? 'is-active' : ''}" data-act="order-stage" data-id="${o.id}" data-stage="done">Напечатано</button>
      </div>
    </div>
    ${o.paid
      ? `<div class="order-paid is-paid">
          <span class="paid-tick"><svg class="ic"><use href="#i-check"></use></svg></span>
          <div class="paid-info"><b>${orderPaidWhen(o)}</b><small>${money(total)} получено</small></div>
          <button class="paid-undo" data-act="order-paid" data-id="${o.id}" data-paid="0">Отменить</button>
        </div>`
      : `<div class="order-paid">
          <div class="paid-info"><b>Оплата не получена</b><small>Ждём ${money(total)}</small></div>
          <button class="btn btn-primary btn-sm" data-act="order-paid" data-id="${o.id}" data-paid="1">Получил · ${money(total)}</button>
        </div>`}
    <div class="order-foot">
      <button class="icon-mini" data-act="edit-order" data-id="${o.id}" aria-label="Изменить заказ"><svg class="ic"><use href="#i-pencil"></use></svg></button>
      <button class="icon-mini danger" data-act="delete-order" data-id="${o.id}" aria-label="Удалить заказ"><svg class="ic"><use href="#i-trash"></use></svg></button>
    </div>
  </article>`;
}

/* ---------- экран: отчёт ---------- */

function dmy(iso) {
  const d = parseDay(iso);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function surnameList(shots) {
  const map = new Map();
  for (const shot of shots) {
    const name = String(shot.patient || '').trim();
    const key = name || 'без фамилии';
    map.set(key, (map.get(key) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
    .join(', ');
}

function buildReport(from, to) {
  if (!from || !to) return { text: '', rows: 0, invalid: true };
  const start = parseDay(from);
  const end = parseDay(to);
  if (start > end) return { text: '', rows: 0, invalid: true };

  const lines = [];
  let totalHours = 0;
  let totalShifts = 0;
  let totalKlt = 0;
  let totalRvg = 0;
  let days = 0;

  for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    const iso = isoDate(cursor);
    const shifts = state.shifts
      .filter((s) => s.date === iso)
      .sort((a, b) => toMin(a.start) - toMin(b.start));
    if (iso === todayISO() && state.activeShift) {
      const activeStart = new Date(state.activeShift.start);
      if (isoDate(activeStart) === iso) {
        const now = new Date();
        shifts.push({
          id: '__active',
          date: iso,
          start: `${pad2(activeStart.getHours())}:${pad2(activeStart.getMinutes())}`,
          end: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
          breakMin: Math.round(activeBreakMs() / 60000),
          rate: Number(state.activeShift.rate) || null,
        });
        shifts.sort((a, b) => toMin(a.start) - toMin(b.start));
      }
    }
    const shots = state.shots
      .filter((s) => localDateOf(s.ts) === iso)
      .sort((a, b) => new Date(a.ts) - new Date(b.ts));
    if (!shifts.length && !shots.length) continue;

    const hours = shifts.reduce((sum, s) => sum + shiftHours(s), 0);
    const ranges = shifts.map((s) => `${hm(s.start)}-${hm(s.end)}`).join(', ');
    const klt = shots.filter((s) => s.type === 'klt');
    const rvg = shots.filter((s) => s.type === 'rvg');

    const parts = [
      `${pad2(cursor.getDate())}.${pad2(cursor.getMonth() + 1)}`,
      ranges || '—',
      `(${hoursNum(hours)})`,
    ];
    if (klt.length) parts.push(`${klt.length} КТ (${surnameList(klt)})`);
    if (rvg.length) parts.push(`${rvg.length} приц (${surnameList(rvg)})`);

    lines.push(parts.join(' '));
    days += 1;
    totalHours += hours;
    totalShifts += shifts.length;
    totalKlt += klt.length;
    totalRvg += rvg.length;
  }

  const head = `Отчёт за ${dmy(from)} — ${dmy(to)}`;
  if (!lines.length) {
    return { text: `${head}\n\nЗа этот период записей нет.`, rows: 0, days: 0, hours: 0, shifts: 0, klt: 0, rvg: 0 };
  }
  const summary = `Всего: ${totalShifts} ${shiftsWord(totalShifts)} · ${hoursNum(totalHours)} ч · ${totalKlt} КТ · ${totalRvg} приц`;
  return {
    text: `${head}\n${summary}\n\n${lines.join('\n')}`,
    rows: lines.length,
    days,
    hours: totalHours,
    shifts: totalShifts,
    klt: totalKlt,
    rvg: totalRvg,
  };
}

function renderReport() {
  const info = buildReport(ui.reportFrom, ui.reportTo);
  const canShare = typeof navigator.share === 'function';

  return `
  <header class="page-head">
    <div>
      <p class="eyebrow">За период</p>
      <h1>Отчёт</h1>
      <p class="page-sub">Дни, часы, КТ и прицельные снимки с фамилиями</p>
    </div>
    <div class="page-actions">
      <button class="btn btn-primary btn-sm" data-act="download-report" ${info.rows ? '' : 'disabled'}><svg class="ic ic-16"><use href="#i-download"></use></svg>Скачать .txt</button>
      <button class="btn btn-ghost btn-sm" data-act="copy-report" ${info.rows ? '' : 'disabled'}><svg class="ic ic-16"><use href="#i-copy"></use></svg>Копировать</button>
      ${canShare ? `<button class="btn btn-ghost btn-sm" data-act="share-report" ${info.rows ? '' : 'disabled'}><svg class="ic ic-16"><use href="#i-share"></use></svg>Поделиться</button>` : ''}
    </div>
  </header>

  <section class="panel report-controls">
    <div class="report-presets">
      <button class="filter-btn" data-act="report-preset" data-preset="current">Этот месяц</button>
      <button class="filter-btn" data-act="report-preset" data-preset="prev">Прошлый месяц</button>
      <button class="filter-btn" data-act="report-preset" data-preset="7">Последние 7 дней</button>
    </div>
    <div class="form-grid">
      <div class="field"><label for="reportFrom">С даты</label><input id="reportFrom" type="date" data-report="from" value="${ui.reportFrom}"></div>
      <div class="field"><label for="reportTo">По дату</label><input id="reportTo" type="date" data-report="to" value="${ui.reportTo}"></div>
    </div>
    <div class="report-meta">
      <span>Дней: <b>${info.rows}</b></span>
      <span>Смен: <b>${info.shifts || 0}</b></span>
      <span>Часов: <b>${hoursNum(info.hours || 0)}</b></span>
      <span>КТ: <b>${info.klt || 0}</b></span>
      <span>Прицельных: <b>${info.rvg || 0}</b></span>
    </div>
    ${info.invalid ? '<p class="hint" style="margin-top:10px;color:var(--bad)">Дата начала позже даты конца — поменяйте период.</p>' : ''}
    <p class="hint" style="margin-top:10px">Формат: день.месяц, время смены, часы в скобках, затем количество и фамилии. Например: <b>21.11 9:00-21:00 (12) 2 КТ (Харитонова, Будилова) 2 приц (Лесникова, Ступина)</b></p>
  </section>

  <section class="panel report-preview">
    <div class="panel-head">
      <h2 class="panel-title"><svg class="ic ic-18"><use href="#i-report"></use></svg>Предпросмотр</h2>
      <span class="panel-note">${info.rows ? `${info.rows} дн.` : 'пусто'}</span>
    </div>
    ${info.rows ? `<div class="report-text">${esc(info.text)}</div>` : emptyState('report', info.invalid ? 'Проверьте период' : 'За этот период нет записей', info.invalid ? 'Дата начала должна быть раньше даты конца.' : 'Измените период или добавьте смены и снимки.')}
  </section>`;
}

function downloadReport() {
  const info = buildReport(ui.reportFrom, ui.reportTo);
  if (!info.rows) { toast('За этот период нет записей', 'err'); return; }
  const blob = new Blob([info.text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `otchet-${ui.reportFrom}_${ui.reportTo}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast('Отчёт скачан');
}

async function copyReport() {
  const info = buildReport(ui.reportFrom, ui.reportTo);
  if (!info.rows) { toast('За этот период нет записей', 'err'); return; }
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(info.text);
    } else {
      const area = document.createElement('textarea');
      area.value = info.text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    toast('Отчёт скопирован');
  } catch (err) {
    console.error(err);
    toast('Не удалось скопировать отчёт', 'err');
  }
}

async function shareReport() {
  const info = buildReport(ui.reportFrom, ui.reportTo);
  if (!info.rows) { toast('За этот период нет записей', 'err'); return; }
  try {
    await navigator.share({ title: 'Отчёт ДентПульс', text: info.text });
  } catch (err) {
    if (err && err.name !== 'AbortError') toast('Не удалось открыть «Поделиться»', 'err');
  }
}

/* ---------- экран: итоги года ---------- */

function renderYear() {
  const year = new Date().getFullYear();
  const y = yearStats(year);
  const name = (state.settings.userName || '').trim();
  const tech = isTech();
  const avg = y.shiftCount ? y.hours / y.shiftCount : 0;
  const range = year === new Date().getFullYear() ? `01.01 — ${dmy(todayISO())}` : `01.01 — 31.12.${year}`;
  const hoursBig = nf.format(Math.round(y.hours));
  const incomeBig = nf.format(Math.round(y.totalMoney));

  const detailTiles = `
    <article class="y-stat">
      ${snowcapMarkup('small')}
      <div class="y-stat-top"><span class="y-stat-label">Смены</span><span class="y-stat-ico"><svg class="ic"><use href="#i-calendar"></use></svg></span></div>
      <div class="y-stat-value">${y.shiftCount}</div>
      <div class="y-stat-sub">${y.shiftCount ? `в среднем ${fmtH(avg)} за смену` : 'пока нет смен'}</div>
    </article>
    <article class="y-stat">
      ${snowcapMarkup('small')}
      <div class="y-stat-top"><span class="y-stat-label">Снимки</span><span class="y-stat-ico"><svg class="ic"><use href="#i-scan"></use></svg></span></div>
      <div class="y-stat-value">${y.shotCount}</div>
      <div class="y-stat-sub">КЛКТ ${y.klt} · РВГ ${y.rvg}</div>
    </article>
    ${tech ? `<article class="y-stat">
      ${snowcapMarkup('small')}
      <div class="y-stat-top"><span class="y-stat-label">Шаблоны</span><span class="y-stat-ico"><svg class="ic"><use href="#i-printer"></use></svg></span></div>
      <div class="y-stat-value">${y.orderCount}</div>
      <div class="y-stat-sub">${y.orderCount ? `из них ${y.selfMadeCount} — смоделировано и напечатано самостоятельно` : 'заказов пока нет'}</div>
    </article>` : `<article class="y-stat">
      ${snowcapMarkup('small')}
      <div class="y-stat-top"><span class="y-stat-label">Дней с записями</span><span class="y-stat-ico"><svg class="ic"><use href="#i-calendar"></use></svg></span></div>
      <div class="y-stat-value">${y.days.size}</div>
      <div class="y-stat-sub">дней, когда были смены или снимки</div>
    </article>`}
    <article class="y-stat">
      ${snowcapMarkup('small')}
      <div class="y-stat-top"><span class="y-stat-label">Серия</span><span class="y-stat-ico"><svg class="ic"><use href="#i-flame"></use></svg></span></div>
      <div class="y-stat-value">${y.longestStreak} <small>${daysWord(y.longestStreak)}</small></div>
      <div class="y-stat-sub">самая длинная серия смен подряд</div>
    </article>`;

  const longest = y.longestShift
    ? `<div class="rec-main"><div class="rec-title">Самая длинная смена</div><div class="rec-value">${dateLabel(y.longestShift.date)}</div></div><div class="rec-big">${fmtH(y.longestShift.hours)}</div>`
    : `<div class="rec-main"><div class="rec-title">Самая длинная смена</div><div class="rec-value">Пока нет данных</div></div><div class="rec-big">—</div>`;
  const bestDay = y.bestDay
    ? `<div class="rec-main"><div class="rec-title">Лучший день</div><div class="rec-value">${dateLabel(y.bestDay.iso)} <span>· ${weekday(y.bestDay.iso)}</span></div></div><div class="rec-big">${money(y.bestDay.earnings)}</div>`
    : `<div class="rec-main"><div class="rec-title">Лучший день</div><div class="rec-value">Пока нет данных</div></div><div class="rec-big">—</div>`;
  const bestMonth = y.bestMonth
    ? `<div class="rec-main"><div class="rec-title">Лучший месяц</div><div class="rec-value">${y.bestMonth.label}</div></div><div class="rec-big">${fmtH(y.bestMonth.hours)}</div>`
    : `<div class="rec-main"><div class="rec-title">Лучший месяц</div><div class="rec-value">Пока нет данных</div></div><div class="rec-big">—</div>`;
  const fourthRecord = tech
    ? (y.favoriteTemplate
      ? `<span class="rec-ico">✚</span>${`<div class="rec-main"><div class="rec-title">Любимый шаблон</div><div class="rec-value">${esc(y.favoriteTemplate.name)}</div></div><div class="rec-big">${y.favoriteTemplate.count}</div>`}`
      : `<span class="rec-ico">✚</span><div class="rec-main"><div class="rec-title">Любимый шаблон</div><div class="rec-value">Пока нет данных</div></div><div class="rec-big">—</div>`)
    : `<span class="rec-ico">✚</span><div class="rec-main"><div class="rec-title">Дней с записями</div><div class="rec-value">${y.days.size} ${daysWord(y.days.size)}</div></div><div class="rec-big">${y.days.size}</div>`;

  return `<div class="year-view">
    <div class="year-top">
      <button class="year-back" data-act="year-back"><svg class="ic"><use href="#i-chevron-left"></use></svg>Назад</button>
      <button class="year-share" data-act="share-year" aria-label="Поделиться открыткой"><svg class="ic"><use href="#i-share"></use></svg></button>
    </div>

    <p class="eyebrow">Итоги года · ДентПульс</p>
    <h1>Мой ${year}</h1>
    <p class="year-sub">${name ? `${esc(name)}, год получился насыщенным ✨` : 'Год получился насыщенным ✨'}</p>

    <div class="snow-tile snow-tile-hero">
      ${snowcapMarkup('hero')}
      <section class="hero-card">
        <div class="hero-cap"><span>Мой год в цифрах</span><span>${range}</span></div>
        <div class="hero-year">
          <b>${year}</b>
          <span class="tooth-mascot year-mascot">${santaToothSvg()}</span>
        </div>
        <div class="hero-sub">Спасибо, что этот год был с тобой ❄</div>
        <div class="hero-numbers">
          <div><div class="hn-label">Отработано</div><div class="hn-value">${hoursBig} <small>ч</small></div></div>
          <div><div class="hn-label">Доход</div><div class="hn-value">${incomeBig} <small>${esc(state.settings.currency)}</small></div></div>
        </div>
        <div class="hero-foot"><span>${y.shiftCount} ${shiftsWord(y.shiftCount)}</span><span>${y.shotCount} ${shotsWord(y.shotCount)}</span>${tech ? `<span>${y.orderCount} ${ordersWord(y.orderCount)}</span>` : ''}</div>
      </section>
    </div>

    <div class="sec-label">Год в деталях</div>
    <div class="y-stats">${detailTiles}</div>

    <div class="sec-label">Личные рекорды</div>
    <section class="records">
      ${snowcapMarkup('small')}
      <div class="record"><span class="rec-ico">⏱</span>${longest}</div>
      <div class="record"><span class="rec-ico">✦</span>${bestDay}</div>
      <div class="record"><span class="rec-ico">☾</span>${bestMonth}</div>
      <div class="record">${fourthRecord}</div>
    </section>

    <section class="share-card">
      ${snowcapMarkup('small')}
      <div class="postcard-mini">
        <div class="pm-brand">ДентПульс</div>
        <div class="pm-year">${year}</div>
        <div class="pm-line"></div>
        <div class="pm-val">${hoursBig} ч<span>отработано</span></div>
        <div class="pm-val">${incomeBig} ${esc(state.settings.currency)}<span>доход</span></div>
      </div>
      <div class="share-text">
        <div class="share-title">Открытка с итогами</div>
        <div class="share-sub">Поделись своими цифрами года — без фамилий пациентов.</div>
      </div>
    </section>
    <div class="share-btns">
      <button class="share-main" data-act="share-year"><svg class="ic"><use href="#i-share"></use></svg>Поделиться открыткой</button>
      <button class="share-alt" data-act="download-year" aria-label="Скачать открытку"><svg class="ic"><use href="#i-download"></use></svg></button>
    </div>
    <p class="privacy">На открытке только твои цифры и имя. Фамилии пациентов и данные снимков не попадают в картинку.</p>
    <div class="year-end"><span>❄</span> С наступающим Новым годом! <span>❄</span></div>
  </div>`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawPostcardMascot(ctx, x, y, scale) {
  const path = (d, fill, stroke = null, width = 1.5, opacity = 1) => {
    ctx.save();
    ctx.globalAlpha = opacity;
    const p = new Path2D(d);
    if (fill) { ctx.fillStyle = fill; ctx.fill(p); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(p); }
    ctx.restore();
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  path('M21 27c-4 6-4 16-2 24 2 9 4 15 8 15 4 0 4-12 8-12s4 12 8 12c4 0 6-6 8-15 2-8 2-18-2-24-5-5-23-5-28 0z', '#f5fbff');
  path('M21 27c-4 6-4 16-2 24 2 9 4 15 8 15', null, '#d6eafc', 1.5);
  path('M19 24C20 10 36 5 45 10c6 3 8 9 6 17z', '#ee5366');
  path('M43 12c5 1 8 5 8 11', null, '#c9364d', 1.6, .7);
  path('M17 24c11-5 24-5 35 1l-1 7c-11-5-22-5-33-1z', '#fff', '#dcecfc', 1.2);
  path('M50 4a6 6 0 1 1-0.1 12a6 6 0 1 1 0.1-12z', '#fff', '#dcecfc', 1.2);
  ctx.fillStyle = '#1b2a44';
  for (const [cx, cy, r] of [[28, 40, 1.9], [39, 40, 1.9], [25.5, 43, 2], [41.5, 43, 2]]) {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  }
  path('M29.5 46.5Q33.5 50 37.5 46.5', null, '#1b2a44', 1.8);
  ctx.restore();
}

function yearPostcardCanvas(year) {
  const stats = yearStats(year);
  const name = (state.settings.userName || '').trim() || 'Мой год';
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const bg = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  bg.addColorStop(0, '#15365b');
  bg.addColorStop(.42, '#17284c');
  bg.addColorStop(.77, '#2b1d50');
  bg.addColorStop(1, '#382356');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const glow = (x, y, r, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  glow(920, 80, 420, 'rgba(152,234,255,.5)');
  glow(-20, 1300, 380, 'rgba(114,91,255,.35)');
  ctx.fillStyle = 'rgba(226,247,255,.12)';
  ctx.font = '340px Manrope, sans-serif';
  ctx.fillText('❄', 760, 470);
  ctx.font = '120px Manrope, sans-serif';
  ctx.fillText('❄', 55, 1130);

  // brand
  const markGradient = ctx.createLinearGradient(86, 100, 164, 166);
  markGradient.addColorStop(0, '#9feaff');
  markGradient.addColorStop(1, '#bea9ff');
  roundRectPath(ctx, 86, 100, 72, 72, 22);
  ctx.fillStyle = markGradient;
  ctx.fill();
  ctx.save();
  ctx.translate(102, 112);
  ctx.scale(1.85, 1.85);
  ctx.fillStyle = '#061b33';
  ctx.fill(new Path2D('M12 3.2c-2.1 0-3 .9-4.6.9-1.1 0-2 .5-2.6 1.4-.9 1.3-.8 3.2-.5 5.1.2 1.4.5 2.6.8 3.9.3 1.2.5 2.6.9 3.7.3.9.7 1.7 1.4 1.7.8 0 1.2-.9 1.6-2.2.4-1.3.7-2.7 1.5-2.7s1.1 1.4 1.5 2.7c.4 1.3.8 2.2 1.6 2.2.7 0 1.1-.8 1.4-1.7.4-1.1.6-2.5.9-3.7.3-1.3.6-2.5.8-3.9.3-1.9.4-3.8-.5-5.1-.6-.9-1.5-1.4-2.6-1.4-1.6 0-2.5-.9-4.6-.9z'));
  ctx.restore();
  ctx.fillStyle = '#f2fbff';
  ctx.font = '800 38px Manrope, sans-serif';
  ctx.fillText('ДентПульс', 176, 149);
  ctx.fillStyle = '#b8dcef';
  ctx.font = '800 24px Manrope, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('ИТОГИ ГОДА', 994, 145);
  ctx.textAlign = 'left';

  // title
  ctx.fillStyle = '#f6fdff';
  ctx.font = '800 212px Manrope, sans-serif';
  ctx.fillText(String(year), 82, 440);
  ctx.fillStyle = '#9fc6df';
  ctx.font = '800 28px Manrope, sans-serif';
  ctx.fillText('МОЙ ГОД В ЦИФРАХ', 90, 512);
  ctx.fillStyle = '#eaf8ff';
  ctx.font = '800 38px Manrope, sans-serif';
  ctx.fillText(name, 90, 570);

  // quote
  ctx.fillStyle = '#c5e3f8';
  ctx.font = '700 36px Manrope, sans-serif';
  ctx.fillText('Спасибо, что этот год был с тобой ❄', 90, 700);

  // mascot
  drawPostcardMascot(ctx, 790, 205, 3.5);

  // divider
  ctx.strokeStyle = 'rgba(224,245,255,.2)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(86, 835); ctx.lineTo(994, 835); ctx.stroke();

  const fitFont = (text, weight, size, maxWidth, family = 'Manrope, sans-serif') => {
    let s = size;
    do { ctx.font = `${weight} ${s}px ${family}`; s -= 2; } while (ctx.measureText(text).width > maxWidth && s > 28);
    return ctx.font;
  };
  const currency = state.settings.currency || '₽';
  ctx.fillStyle = '#a3c5dd';
  ctx.font = '800 26px Manrope, sans-serif';
  ctx.fillText('ОТРАБОТАНО', 90, 910);
  ctx.fillText('ДОХОД', 580, 910);

  const hoursText = `${nf.format(Math.round(stats.hours))} ч`;
  const incomeText = `${nf.format(Math.round(stats.totalMoney))} ${currency}`;
  ctx.fillStyle = '#f7fdff';
  fitFont(hoursText, 800, 92, 430);
  ctx.fillText(hoursText, 86, 1010);
  fitFont(incomeText, 800, 92, 420);
  ctx.fillText(incomeText, 576, 1010);

  // chips
  const chips = [`${stats.shiftCount} ${shiftsWord(stats.shiftCount)}`, `${stats.shotCount} ${shotsWord(stats.shotCount)}`, ...(isTech() ? [`${stats.orderCount} ${ordersWord(stats.orderCount)}`, `${stats.selfMadeCount} сделано самостоятельно`] : [])];
  let cx = 90;
  let cy = 1080;
  ctx.font = '700 27px Manrope, sans-serif';
  for (const chip of chips) {
    const tw = ctx.measureText(chip).width;
    const w = tw + 44;
    if (cx + w > 994) { cx = 90; cy += 62; }
    roundRectPath(ctx, cx, cy - 33, w, 46, 23);
    ctx.fillStyle = 'rgba(209,238,255,.09)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(216,241,255,.22)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#e7f8ff';
    ctx.font = '700 27px Manrope, sans-serif';
    ctx.fillText(chip, cx + 22, cy);
    cx += w + 14;
  }

  // footer
  ctx.strokeStyle = 'rgba(224,245,255,.14)';
  ctx.beginPath(); ctx.moveTo(86, 1288); ctx.lineTo(994, 1288); ctx.stroke();
  ctx.fillStyle = '#a7c8df';
  ctx.font = '700 28px Manrope, sans-serif';
  ctx.fillText('С наступающим Новым годом!', 90, 1352);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#e7f8ff';
  ctx.font = '800 30px Manrope, sans-serif';
  ctx.fillText(`❄ ${year}`, 992, 1352);
  ctx.textAlign = 'left';

  return canvas;
}

function yearPostcardBlob(year) {
  const canvas = yearPostcardCanvas(year);
  if (!canvas) return Promise.resolve(null);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function downloadYearPostcard(year) {
  try {
    const blob = await yearPostcardBlob(year);
    if (!blob) throw new Error('no blob');
    downloadBlob(blob, `dentpulse-itogi-${year}.png`);
    toast('Открытка сохранена');
  } catch (err) {
    console.error(err);
    toast('Не удалось сохранить открытку', 'err');
  }
}

async function shareYearPostcard(year) {
  try {
    const blob = await yearPostcardBlob(year);
    if (!blob) throw new Error('no blob');
    const file = new File([blob], `dentpulse-itogi-${year}.png`, { type: 'image/png' });
    if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `Итоги ${year} — ДентПульс`, text: 'Мой год в цифрах' });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        console.warn('share:', err);
      }
    }
    downloadBlob(blob, `dentpulse-itogi-${year}.png`);
    toast('Открытка сохранена');
  } catch (err) {
    console.error(err);
    toast('Не удалось сделать открытку', 'err');
  }
}

/* ---------- экран: настройки ---------- */

function renderSettings() {
  const st = state.settings;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  return `
  <header class="page-head">
    <div>
      <p class="eyebrow">Личные параметры</p>
      <h1>Настройки</h1>
      <p class="page-sub">${BUILD_MODE === 'assistant' ? 'Имя, ставки, отчёты, оформление и копии' : 'Роль, ставки, отчёты, оформление и копии'}</p>
    </div>
  </header>

  ${installBlock(isIOS)}

  <div class="settings-stack">
    <form class="panel set-card span-2" data-form="settings">
      <div class="set-title"><svg class="ic ic-18"><use href="#i-user"></use></svg>Профиль и ставки</div>
      <div class="form-grid">
        <div class="field span-2">
          <label for="setName">Как вас зовут</label>
          <input id="setName" name="userName" value="${esc(st.userName)}" placeholder="Имя для приветствия" maxlength="30" autocomplete="given-name">
        </div>
        ${BUILD_MODE === 'assistant' ? `<div class="field span-2">
          <label>Версия</label>
          <span class="assistant-badge">Ассистент</span>
          <p class="hint">Смены, снимки, отчёты и итоги года. Шаблоны и заказы есть только в версии «Ассистент + техник».</p>
        </div>` : `<div class="field span-2">
          <label>Роль</label>
          ${rolePicker(st.role)}
          <p class="hint">Ассистент: смены, снимки, отчёты. «Ассистент + техник»: ещё шаблоны и заказы. Заказы сохраняются при смене роли.</p>
        </div>`}
        <div class="field">
          <label for="setRate">Ставка за час</label>
          <div class="unit"><input id="setRate" name="hourlyRate" type="number" min="0" step="10" inputmode="decimal" value="${st.hourlyRate}"><span>${esc(st.currency)}</span></div>
        </div>
        <div class="field">
          <label for="setCurrency">Символ валюты</label>
          <input id="setCurrency" name="currency" maxlength="4" value="${esc(st.currency)}" placeholder="₽">
        </div>
        <div class="field">
          <label for="setKlt">КЛКТ за снимок</label>
          <div class="unit"><input id="setKlt" name="priceKlt" type="number" min="0" step="10" inputmode="decimal" value="${st.priceKlt}"><span>${esc(st.currency)}</span></div>
        </div>
        <div class="field">
          <label for="setRvg">Радиовизиография</label>
          <div class="unit"><input id="setRvg" name="priceRvg" type="number" min="0" step="10" inputmode="decimal" value="${st.priceRvg}"><span>${esc(st.currency)}</span></div>
        </div>
        <div class="field">
          <label for="setGoalHours">Цель часов в месяц</label>
          <div class="unit"><input id="setGoalHours" name="goalHours" type="number" min="1" step="1" inputmode="numeric" value="${st.goalHours}"><span>ч</span></div>
        </div>
        <div class="field">
          <label for="setGoalMoney">Цель дохода в месяц</label>
          <div class="unit"><input id="setGoalMoney" name="goalMoney" type="number" min="0" step="1000" inputmode="numeric" value="${st.goalMoney}"><span>${esc(st.currency)}</span></div>
        </div>
        <div class="field">
          <label for="setUsualStart">Обычное начало смены</label>
          <input id="setUsualStart" name="usualStart" type="time" value="${st.usualStart || '09:00'}">
          <p class="hint">Для кнопки «С ${esc(st.usualStart || '09:00')}» на главном экране</p>
        </div>
      </div>
      <button class="btn btn-primary btn-block" style="margin-top:14px">Сохранить настройки</button>
    </form>

    <section class="panel set-card ${isTech() ? '' : 'span-2'}">
      <div class="set-title"><svg class="ic ic-18"><use href="#i-spark"></use></svg>Оформление</div>
      <div class="seg">
        <button class="${st.theme === 'dark' ? 'is-active' : ''}" data-act="set-theme" data-theme="dark"><svg class="ic ic-16"><use href="#i-moon"></use></svg>Тёмная</button>
        <button class="${st.theme === 'light' ? 'is-active' : ''}" data-act="set-theme" data-theme="light"><svg class="ic ic-16"><use href="#i-sun"></use></svg>Светлая</button>
      </div>
      <p class="hint" style="margin:14px 0 8px">Акцентный цвет</p>
      <div class="swatches">
        ${swatch('mint', '#3ee6c0', '#8b7dff', st.accent)}
        ${swatch('lilac', '#b48cff', '#5fd0ff', st.accent)}
        ${swatch('coral', '#ff9a72', '#ff6fae', st.accent)}
        ${swatch('sky', '#5fd2ff', '#7c8cff', st.accent)}
      </div>
      <p class="hint" style="margin:14px 0 8px">Зимнее оформление</p>
      <div class="seg">
        <button class="${(st.winterMode || 'auto') === 'auto' ? 'is-active' : ''}" data-act="set-winter" data-mode="auto">Авто</button>
        <button class="${st.winterMode === 'on' ? 'is-active' : ''}" data-act="set-winter" data-mode="on">Включено</button>
        <button class="${st.winterMode === 'off' ? 'is-active' : ''}" data-act="set-winter" data-mode="off">Выключено</button>
      </div>
      <p class="hint" style="margin-top:6px">Авто — с 1 декабря по 15 января. Снег на плитках, зуб в шапке и зимние акценты.</p>
    </section>

    ${isTech() ? `<section class="panel set-card">
      <div class="set-title"><svg class="ic ic-18"><use href="#i-printer"></use></svg>Виды шаблонов</div>
      <p class="set-desc">Быстрый выбор при создании заказа. Цену можно изменить вручную.</p>
      <div class="preset-list">
        ${st.presets.map((p) => `<div class="preset-row">
          <span class="preset-name">${esc(p.name)}</span>
          <span class="preset-price">${money(p.price)}</span>
          <button class="icon-mini danger" data-act="preset-delete" data-id="${p.id}" aria-label="Удалить шаблон"><svg class="ic"><use href="#i-trash"></use></svg></button>
        </div>`).join('')}
      </div>
      <form class="preset-add" data-form="preset">
        <input name="name" placeholder="Название" maxlength="50" required aria-label="Название шаблона">
        <input name="price" type="number" min="0" step="50" inputmode="decimal" placeholder="Цена" required aria-label="Цена">
        <button class="icon-btn" type="submit" aria-label="Добавить шаблон"><svg class="ic ic-18"><use href="#i-plus"></use></svg></button>
      </form>
    </section>` : ''}

    <section class="panel set-card span-2">
      <div class="set-title"><svg class="ic ic-18"><use href="#i-download"></use></svg>Данные</div>
      <p class="set-desc">Всё хранится только на этом устройстве, в памяти Safari. Перед очисткой истории Safari сделайте резервную копию.</p>
      <div class="data-actions">
        <button class="btn btn-ghost" data-act="export"><svg class="ic ic-16"><use href="#i-download"></use></svg>Скачать копию</button>
        <button class="btn btn-ghost" data-act="import"><svg class="ic ic-16"><use href="#i-upload"></use></svg>Загрузить копию</button>
        <button class="btn btn-ghost" data-act="demo"><svg class="ic ic-16"><use href="#i-spark"></use></svg>Демо-данные</button>
        <button class="btn btn-danger" data-act="clear"><svg class="ic ic-16"><use href="#i-trash"></use></svg>Очистить записи</button>
      </div>
      <input type="file" id="importFile" accept="application/json,.json" hidden>
      <p class="hint" style="margin-top:10px">Файл копии — обычный JSON. Его можно сохранить в «Файлы» или отправить себе в заметки.</p>
    </section>

    <section class="panel set-card span-2">
      <div class="set-title"><svg class="ic ic-18"><use href="#i-info"></use></svg>Как это работает</div>
      <div class="install-steps" style="padding-left:18px">
        <p style="font-size:12px;color:var(--muted);line-height:1.6">«Смена» считает часы по таймеру или вручную, «Снимки» — количество КЛКТ и РВГ с фамилиями пациентов, «Отчёт» собирает дни периода в текстовый файл.${isTech() ? ' «Шаблоны» — заказы на печать с оплатой.' : ''}</p>
      </div>
      <div class="about"><b>ДентПульс</b> · версия 1.8 · ${BUILD_MODE === 'assistant' ? 'Ассистент' : 'Ассистент + техник'}<br>Сделано для ассистента стоматолога</div>
    </section>
  </div>`;
}

function rolePicker(role) {
  return `<div class="role-pick">
    <label><input type="radio" name="role" value="assistant" ${role === 'assistant' ? 'checked' : ''}><span><b>Ассистент</b><small>Смены и снимки</small></span></label>
    <label><input type="radio" name="role" value="both" ${role === 'both' ? 'checked' : ''}><span><b>Ассистент + техник</b><small>Плюс шаблоны</small></span></label>
  </div>`;
}

function swatch(id, c1, c2, active) {
  return `<button class="swatch ${active === id ? 'is-active' : ''}" style="--sw:${c1};--sw2:${c2}" data-act="set-accent" data-accent="${id}" aria-label="Акцент ${id}"></button>`;
}

function installBlock(isIOS) {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return '';

  if (deferredPrompt) {
    return `<div class="install-box">
      <svg class="ic ic-20"><use href="#i-download"></use></svg>
      <div style="flex:1">
        <b>Установить приложение</b>
        <p>Добавьте ДентПульс на домашний экран — будет открываться без адресной строки.</p>
        <button class="btn btn-primary btn-sm" style="margin-top:8px" data-act="install">Установить</button>
      </div>
    </div>`;
  }

  if (isIOS) {
    return `<div class="install-box">
      <svg class="ic ic-20"><use href="#i-info"></use></svg>
      <div>
        <b>Установка на iPhone</b>
        <p>Откройте сайт в Safari и добавьте на домашний экран:</p>
        <ol class="install-steps">
          <li>Нажмите «Поделиться» <span style="opacity:.7">(квадрат со стрелкой вверх)</span></li>
          <li>Выберите «На экран «Домой»»</li>
          <li>Нажмите «Добавить» — иконка появится на рабочем столе</li>
        </ol>
      </div>
    </div>`;
  }

  return `<div class="install-box">
    <svg class="ic ic-20"><use href="#i-info"></use></svg>
    <div>
      <b>Работает как приложение</b>
      <p>Откройте сайт на iPhone в Safari и добавьте на домашний экран через «Поделиться» → «На экран «Домой»».</p>
    </div>
  </div>`;
}

/* ---------- пустые состояния ---------- */

function emptyState(icon, title, text) {
  return `<div class="empty">
    <div class="empty-ico"><svg class="ic"><use href="#i-${icon}"></use></svg></div>
    <b>${esc(title)}</b>
    <p>${esc(text)}</p>
  </div>`;
}

/* ---------- модальные окна ---------- */

const modalRoot = $('#modalRoot');
let lastFocus = null;
let modalOnClose = null;

function openModal(html, opts = {}) {
  lastFocus = document.activeElement;
  modalOnClose = opts.onClose || null;

  modalRoot.innerHTML = `<div class="modal-backdrop">
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1" aria-label="${esc(opts.title || 'Окно')}">${html}</div>
  </div>`;

  const backdrop = modalRoot.firstElementChild;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  document.body.classList.add('modal-open');
  if (opts.onMount) opts.onMount(modalRoot);

  if (window.matchMedia('(pointer: fine)').matches) {
    const first = modalRoot.querySelector('.modal-body input:not([type=hidden]):not([type=radio]), .modal-body select, .modal-body textarea');
    const target = first || modalRoot.querySelector('.modal');
    if (opts.autofocus !== false && target) setTimeout(() => target.focus({ preventScroll: true }), 80);
  }
}

function closeModal() {
  if (!modalRoot.firstElementChild) return;
  const onClose = modalOnClose;
  modalOnClose = null;
  modalRoot.innerHTML = '';
  document.body.classList.remove('modal-open');
  if (lastFocus && typeof lastFocus.focus === 'function') {
    try { lastFocus.focus({ preventScroll: true }); } catch (err) { /* noop */ }
  }
  lastFocus = null;
  if (onClose) onClose();
}

function askConfirm({ title = 'Подтвердите действие', text = '', confirm = 'Подтвердить', danger = true }) {
  return new Promise((resolve) => {
    openModal(`
      <div class="modal-head">
        <div><h3 class="modal-title">${esc(title)}</h3></div>
        <button class="modal-x" data-act="modal-close" aria-label="Закрыть"><svg class="ic"><use href="#i-close"></use></svg></button>
      </div>
      ${text ? `<p class="muted" style="font-size:12.5px;line-height:1.55">${esc(text)}</p>` : ''}
      <div class="modal-actions">
        <button class="btn btn-ghost" data-confirm="no">Отмена</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm="yes">${esc(confirm)}</button>
      </div>`,
    {
      title,
      onMount(root) {
        root.querySelector('[data-confirm=no]').addEventListener('click', () => { resolve(false); closeModal(); });
        root.querySelector('[data-confirm=yes]').addEventListener('click', () => { resolve(true); closeModal(); });
      },
      onClose() { resolve(false); },
    });
  });
}

/* ---------- модалки: смена ---------- */

function openShiftModal(id = null, opts = {}) {
  const s = id ? state.shifts.find((x) => x.id === id) : null;
  const presetDate = opts.date || (s ? s.date : todayISO());
  const returnDay = opts.returnDay || '';
  openModal(`
    <div class="modal-head">
      <div>
        <h3 class="modal-title">${s ? 'Изменить смену' : 'Новая смена'}</h3>
        <p class="modal-sub">${s ? dateLabel(s.date) : 'Заполните время работы и перерыв'}</p>
      </div>
      <button class="modal-x" data-act="modal-close" aria-label="Закрыть"><svg class="ic"><use href="#i-close"></use></svg></button>
    </div>
    <form data-form="shift">
      <input type="hidden" name="id" value="${s ? s.id : ''}">
      <input type="hidden" name="returnDay" value="${returnDay}">
      <div class="modal-body">
        <div class="form-grid">
          <div class="field span-2"><label>Дата</label><input type="date" name="date" value="${presetDate}" required></div>
          <div class="field"><label>Начало</label><input type="time" name="start" value="${s ? s.start : '09:00'}" required></div>
          <div class="field"><label>Конец</label><input type="time" name="end" value="${s ? s.end : '18:00'}" required></div>
          <div class="field"><label>Перерыв, минут</label><input type="number" name="breakMin" min="0" max="600" step="5" inputmode="numeric" value="${s ? s.breakMin : 60}"></div>
          <div class="field"><label>Ставка, ${esc(state.settings.currency)}/ч</label><input type="number" name="rate" min="0" step="10" inputmode="decimal" value="${s ? (s.rate ?? state.settings.hourlyRate) : state.settings.hourlyRate}"></div>
          <div class="field span-2"><label>Заметка</label><input name="note" maxlength="120" value="${esc(s ? s.note : '')}" placeholder="Например: подмена, вторая смена"></div>
        </div>
        <div class="modal-total"><span>Итого за смену</span><b data-shift-total>—</b></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-act="modal-close">Отмена</button>
        <button type="submit" class="btn btn-primary">${s ? 'Сохранить' : 'Добавить'}</button>
      </div>
    </form>`,
  { title: 'Смена', onMount(root) { updateShiftTotal(root.querySelector('form')); } });
}

function updateShiftTotal(form) {
  if (!form) return;
  const start = form.start.value;
  const end = form.end.value;
  const brk = Math.max(0, num(form.breakMin.value));
  const rate = Math.max(0, num(form.rate.value));
  let mins = toMin(end) - toMin(start);
  if (mins <= 0) mins += 1440;
  mins -= brk;
  const hours = Math.max(0, mins / 60);
  const out = form.querySelector('[data-shift-total]');
  if (out) out.textContent = `${fmtH(hours)} · ${money(hours * rate)}`;
}

function openActiveStartModal() {
  const a = state.activeShift;
  if (!a) return;
  const d = new Date(a.start);
  openModal(`
    <div class="modal-head">
      <div><h3 class="modal-title">Время начала</h3><p class="modal-sub">Если смена началась раньше — поправьте</p></div>
      <button class="modal-x" data-act="modal-close" aria-label="Закрыть"><svg class="ic"><use href="#i-close"></use></svg></button>
    </div>
    <form data-form="active-start">
      <div class="modal-body">
        <div class="form-grid">
          <div class="field"><label>Дата</label><input type="date" name="date" value="${isoDate(d)}" required></div>
          <div class="field"><label>Время</label><input type="time" name="time" value="${pad2(d.getHours())}:${pad2(d.getMinutes())}" required></div>
        </div>
        <p class="hint">Перерывы сохранятся. Таймер пересчитается автоматически.</p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-act="modal-close">Отмена</button>
        <button type="submit" class="btn btn-primary">Сохранить</button>
      </div>
    </form>`,
  { title: 'Время начала' });
}

/* ---------- модалки: заказ ---------- */

function openOrderModal(id = null, opts = {}) {
  const o = id ? state.orders.find((x) => x.id === id) : null;
  const presets = state.settings.presets;
  const defaultPrice = presets[0] ? presets[0].price : 1500;
  const presetDate = opts.date || (o ? o.date : todayISO());
  const returnDay = opts.returnDay || '';

  openModal(`
    <div class="modal-head">
      <div>
        <h3 class="modal-title">${o ? 'Изменить заказ' : 'Новый заказ'}</h3>
        <p class="modal-sub">Печать шаблона для зуботехнической работы</p>
      </div>
      <button class="modal-x" data-act="modal-close" aria-label="Закрыть"><svg class="ic"><use href="#i-close"></use></svg></button>
    </div>
    <form data-form="order">
      <input type="hidden" name="id" value="${o ? o.id : ''}">
      <input type="hidden" name="returnDay" value="${returnDay}">
      <div class="modal-body">
        <div class="preset-chips">
          ${presets.map((p) => `<button type="button" class="preset-chip" data-act="preset-pick" data-name="${esc(p.name)}" data-price="${p.price}">${esc(p.name)}</button>`).join('')}
        </div>
        <div class="form-grid">
          <div class="field span-2"><label>Название работы</label><input name="name" value="${esc(o ? o.name : '')}" placeholder="Хирургический шаблон" maxlength="80" required></div>
          <div class="field span-2"><label>Пациент / заказ</label><input name="patient" value="${esc(o ? o.patient : '')}" placeholder="Необязательно" maxlength="60"></div>
          <div class="field"><label>Дата</label><input type="date" name="date" value="${presetDate}" required></div>
          <div class="field"><label>Этап работы</label>
            <select name="stage">
              <option value="work" ${o && o.stage === 'done' ? '' : 'selected'}>В работе</option>
              <option value="done" ${o && o.stage === 'done' ? 'selected' : ''}>Напечатано</option>
            </select>
          </div>
          <div class="field"><label>Количество</label><input name="qty" type="number" min="1" step="1" inputmode="numeric" value="${o ? o.qty : 1}"></div>
          <div class="field"><label>Цена за штуку</label><input name="price" type="number" min="0" step="50" inputmode="decimal" value="${o ? o.price : defaultPrice}"></div>
          <div class="field"><label>Оплата</label>
            <select name="paid">
              <option value="0" ${o && o.paid ? '' : 'selected'}>Не получена</option>
              <option value="1" ${o && o.paid ? 'selected' : ''}>Получена</option>
            </select>
          </div>
          <label class="check-field">
            <input type="checkbox" name="selfMade" value="1" ${o && o.selfMade ? 'checked' : ''}>
            <span><b>Смоделировал и напечатал сам</b><small>Плашка на карточке</small></span>
          </label>
          <div class="field span-2"><label>Заметка</label><input name="note" maxlength="160" value="${esc(o ? o.note : '')}" placeholder="Материал, срок, пожелания"></div>
        </div>
        <div class="modal-total"><span>Сумма заказа</span><b data-order-total>—</b></div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-act="modal-close">Отмена</button>
        <button type="submit" class="btn btn-primary">${o ? 'Сохранить' : 'Добавить заказ'}</button>
      </div>
    </form>`,
  { title: 'Заказ', onMount(root) { updateOrderTotal(root.querySelector('form')); } });
}

function updateOrderTotal(form) {
  if (!form) return;
  const qty = Math.max(1, num(form.qty.value, 1));
  const price = Math.max(0, num(form.price.value));
  const out = form.querySelector('[data-order-total]');
  if (out) out.textContent = money(qty * price);
}

/* ---------- модалка: снимок ---------- */

function openShotModal(opts = {}) {
  const shot = opts.id ? state.shots.find((x) => x.id === opts.id) : null;
  if (opts.id && !shot) return;

  const type = shot ? shot.type : (opts.type || 'klt');
  const now = new Date();
  const date = shot ? localDateOf(shot.ts) : (opts.date || todayISO());
  const time = shot
    ? `${pad2(new Date(shot.ts).getHours())}:${pad2(new Date(shot.ts).getMinutes())}`
    : (date === todayISO() ? `${pad2(now.getHours())}:${pad2(now.getMinutes())}` : '12:00');
  const patient = shot ? shot.patient : (opts.patient != null ? opts.patient : ui.patient);
  const price = shot ? shot.price : (type === 'klt' ? state.settings.priceKlt : state.settings.priceRvg);
  const returnDay = opts.returnDay || '';

  openModal(`
    <div class="modal-head">
      <div>
        <h3 class="modal-title">${shot ? 'Изменить снимок' : 'Новый снимок'}</h3>
        <p class="modal-sub">${shot ? dateLabel(localDateOf(shot.ts)) : 'Фамилия попадёт в отчёт за период'}</p>
      </div>
      <div style="display:flex;gap:6px">
        ${shot ? `<button class="icon-mini danger" data-act="delete-shot" data-id="${shot.id}" data-day="${returnDay}" aria-label="Удалить снимок"><svg class="ic"><use href="#i-trash"></use></svg></button>` : ''}
        <button class="modal-x" data-act="modal-close" aria-label="Закрыть"><svg class="ic"><use href="#i-close"></use></svg></button>
      </div>
    </div>
    <form data-form="shot">
      <input type="hidden" name="id" value="${shot ? shot.id : ''}">
      <input type="hidden" name="returnDay" value="${returnDay}">
      <div class="modal-body">
        <div class="field">
          <label>Тип снимка</label>
          <div class="seg-radio">
            <label><input type="radio" name="type" value="klt" ${type === 'klt' ? 'checked' : ''}><span>КЛКТ</span></label>
            <label><input type="radio" name="type" value="rvg" ${type === 'rvg' ? 'checked' : ''}><span>Радиовизиография</span></label>
          </div>
        </div>
        <div class="field">
          <label>Фамилия пациента</label>
          <input name="patient" value="${esc(patient)}" placeholder="Например, Харитонова" maxlength="60" autocomplete="off" autocapitalize="words">
        </div>
        <div class="form-grid">
          <div class="field"><label>Дата</label><input type="date" name="date" value="${date}" required></div>
          <div class="field"><label>Время</label><input type="time" name="time" value="${time}" required></div>
          <div class="field span-2"><label>Цена за снимок</label><div class="unit"><input name="price" type="number" min="0" step="10" inputmode="decimal" value="${price}"><span>${esc(state.settings.currency)}</span></div></div>
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-act="modal-close">Отмена</button>
        <button type="submit" class="btn btn-primary">${shot ? 'Сохранить' : 'Добавить'}</button>
      </div>
    </form>`,
  { title: shot ? 'Снимок' : 'Новый снимок' });
}

/* ---------- модалка: день ---------- */

function openDayModal(date) {
  const st = dayStats(date);
  openModal(`
    <div class="modal-head">
      <div>
        <h3 class="modal-title">${dateLabel(date)}</h3>
        <p class="modal-sub">${DOW_FULL[parseDay(date).getDay()]}${date === todayISO() ? ' · сегодня' : ''}</p>
      </div>
      <button class="modal-x" data-act="modal-close" aria-label="Закрыть"><svg class="ic"><use href="#i-close"></use></svg></button>
    </div>

    <div class="day-stats">
      <div class="day-stat"><b>${fmtH(st.hours)}</b><span>часы</span></div>
      <div class="day-stat"><b>${st.klt + st.rvg}</b><span>снимки</span></div>
      <div class="day-stat"><b>${money(st.earnings)}</b><span>доход</span></div>
    </div>

    ${st.shifts.length ? `<div class="modal-section-title">Смены</div>
      ${st.shifts.map((s) => `<div class="day-row">
        <svg class="ic ic-16" style="color:var(--accent)"><use href="#i-clock"></use></svg>
        <span>${s.start}–${s.end}</span>
        <span class="muted">${fmtH(shiftHours(s))} · ${money(shiftMoney(s))}</span>
        <button class="icon-mini" data-act="edit-shift" data-id="${s.id}" data-day="${date}" aria-label="Изменить смену"><svg class="ic"><use href="#i-pencil"></use></svg></button>
        <button class="icon-mini danger" data-act="delete-shift" data-id="${s.id}" data-day="${date}"><svg class="ic"><use href="#i-trash"></use></svg></button>
      </div>`).join('')}` : ''}

    ${st.shots.length ? `<div class="modal-section-title">Снимки</div>
      ${st.shots.map((s) => `<div class="day-row">
        <svg class="ic ic-16" style="color:${s.type === 'klt' ? 'var(--accent)' : 'var(--accent-2)'}"><use href="#i-${s.type === 'klt' ? 'scan' : 'camera'}"></use></svg>
        <span>${s.type === 'klt' ? 'КЛКТ' : 'РВГ'} · ${fmtDateTime(s.ts)}</span>
        <span class="day-patient">${s.patient ? esc(s.patient) : 'без фамилии'}</span>
        <span class="muted">${money(s.price)}</span>
        <button class="icon-mini" data-act="edit-shot" data-id="${s.id}" data-day="${date}" aria-label="Изменить снимок"><svg class="ic"><use href="#i-pencil"></use></svg></button>
        <button class="icon-mini danger" data-act="delete-shot" data-id="${s.id}" data-day="${date}" aria-label="Удалить снимок"><svg class="ic"><use href="#i-trash"></use></svg></button>
      </div>`).join('')}` : ''}

    ${isTech() && st.orders.length ? `<div class="modal-section-title">Шаблоны</div>
      ${st.orders.map((o) => `<div class="day-row">
        <svg class="ic ic-16" style="color:var(--warn)"><use href="#i-printer"></use></svg>
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(o.name)}</span>
        <span class="pill pill-${(STAGES[o.stage] || STAGES.work).cls}" style="margin-left:auto">${stageLabel(o.stage)}</span>
        ${o.paid ? '<span class="pill pill-paid">Оплачено</span>' : (o.stage === 'done' ? '<span class="pill pill-wait">Ждёт оплаты</span>' : '')}
        <span class="muted">${money(o.qty * o.price)}</span>
      </div>`).join('')}` : ''}

    ${!st.shifts.length && !st.shots.length && !(isTech() && st.orders.length) ? emptyState('calendar', 'День без записей', 'Добавьте смену или снимки за этот день.') : ''}

    <div class="day-add ${isTech() ? '' : 'day-add-3'}">
      <button class="btn btn-ghost" data-act="day-add-shift" data-date="${date}"><svg class="ic ic-16"><use href="#i-plus"></use></svg>Смена</button>
      ${isTech() ? `<button class="btn btn-ghost" data-act="day-add-order" data-date="${date}"><svg class="ic ic-16"><use href="#i-plus"></use></svg>Заказ</button>` : ''}
      <button class="btn btn-ghost" data-act="day-shot" data-type="klt" data-date="${date}">+ КЛКТ</button>
      <button class="btn btn-ghost" data-act="day-shot" data-type="rvg" data-date="${date}">+ РВГ</button>
    </div>`,
  { title: dateLabel(date) });
}

/* ---------- модалка: быстрое добавление ---------- */

function openQuickModal() {
  openModal(`
    <div class="modal-head">
      <div><h3 class="modal-title">Быстрое добавление</h3><p class="modal-sub">Что нужно записать?</p></div>
      <button class="modal-x" data-act="modal-close" aria-label="Закрыть"><svg class="ic"><use href="#i-close"></use></svg></button>
    </div>
    <div class="quick-grid">
      <button class="quick-item" data-act="quick-shot" data-type="klt">
        <span class="qi" style="--qc:var(--accent)"><svg class="ic ic-20"><use href="#i-scan"></use></svg></span>
        <b>Снимок КЛКТ</b><span>+${money(state.settings.priceKlt)}</span>
      </button>
      <button class="quick-item" data-act="quick-shot" data-type="rvg">
        <span class="qi" style="--qc:var(--accent-2)"><svg class="ic ic-20"><use href="#i-camera"></use></svg></span>
        <b>Радиовизиография</b><span>+${money(state.settings.priceRvg)}</span>
      </button>
      ${isTech() ? `<button class="quick-item" data-act="quick-order">
        <span class="qi" style="--qc:var(--warn)"><svg class="ic ic-20"><use href="#i-printer"></use></svg></span>
        <b>Заказ на печать</b><span>Шаблон для пациента</span>
      </button>` : ''}
      <button class="quick-item" data-act="${state.activeShift ? 'nav-shift' : 'quick-start'}">
        <span class="qi" style="--qc:var(--sky)"><svg class="ic ic-20"><use href="#i-${state.activeShift ? 'clock' : 'play'}"></use></svg></span>
        <b>${state.activeShift ? 'Текущая смена' : 'Начать смену'}</b><span>${state.activeShift ? 'Таймер идёт' : 'Запустить таймер'}</span>
      </button>
    </div>`,
  { title: 'Быстрое добавление' });
}

/* ---------- онбординг ---------- */

function openOnboarding() {
  openModal(`
    <div class="modal-head">
      <div>
        <p class="eyebrow" style="margin-bottom:6px">Добро пожаловать</p>
        <h3 class="modal-title">Настроим под вас</h3>
        <p class="modal-sub">Роль, имя и ставки — и можно начинать. Всё меняется в настройках.</p>
      </div>
      <button class="modal-x" data-act="modal-close" aria-label="Закрыть"><svg class="ic"><use href="#i-close"></use></svg></button>
    </div>
    <form data-form="onboarding">
      <div class="modal-body">
        <div class="field">
          <label>Кто вы?</label>
          ${rolePicker(state.settings.role)}
          <p class="hint">Ассистент — смены и снимки. «Ассистент + техник» — ещё шаблоны и заказы. Роль меняется в настройках.</p>
        </div>
        <div class="field"><label>Ваше имя</label><input name="userName" placeholder="Например, Аня" maxlength="30" autocomplete="given-name"></div>
        <div class="form-grid">
          <div class="field"><label>Ставка за час</label><div class="unit"><input name="hourlyRate" type="number" min="0" step="10" inputmode="decimal" value="${state.settings.hourlyRate}"><span>${esc(state.settings.currency)}</span></div></div>
          <div class="field"><label>КЛКТ за снимок</label><div class="unit"><input name="priceKlt" type="number" min="0" step="10" inputmode="decimal" value="${state.settings.priceKlt}"><span>${esc(state.settings.currency)}</span></div></div>
          <div class="field span-2"><label>Радиовизиография за снимок</label><div class="unit"><input name="priceRvg" type="number" min="0" step="10" inputmode="decimal" value="${state.settings.priceRvg}"><span>${esc(state.settings.currency)}</span></div></div>
        </div>
        <p class="hint">Ставки можно поменять в любой момент — уже сохранённые записи не изменятся.</p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-act="skip-onboarding">Позже</button>
        <button type="submit" class="btn btn-primary">Начать</button>
      </div>
    </form>`,
  { title: 'Настройка', autofocus: false });
}

/* ---------- действия ---------- */

function startShiftAt(when) {
  if (state.activeShift) return;
  if (!(when instanceof Date) || Number.isNaN(when.getTime())) return;
  if (when.getTime() > Date.now()) {
    toast('Это время ещё не наступило', 'err');
    return;
  }
  state.activeShift = { start: when.toISOString(), rate: state.settings.hourlyRate, breaks: [] };
  save();
  render(true);
  if (navigator.vibrate) navigator.vibrate(10);
  const started = fmtDateTime(when.toISOString());
  const backdated = Date.now() - when.getTime() > 60000;
  toast(`Смена началась${backdated ? ` с ${started}` : ''} — хорошего дня!`);
}

function startWithUsual() {
  const [h, m] = String(state.settings.usualStart || '09:00').split(':').map(Number);
  const when = new Date();
  when.setHours(h || 9, m || 0, 0, 0);
  if (when.getTime() > Date.now()) {
    // Обычное время ещё не наступило — начинаем с текущего момента.
    startShiftAt(new Date());
    return;
  }
  startShiftAt(when);
}

function openStartTimeModal() {
  const fallback = state.settings.usualStart || `${pad2(new Date().getHours())}:${pad2(new Date().getMinutes())}`;
  openModal(`
    <div class="modal-head">
      <div><h3 class="modal-title">Начать смену с другого времени</h3><p class="modal-sub">Сегодня, ${dateLabel(todayISO())}</p></div>
      <button class="modal-x" data-act="modal-close" aria-label="Закрыть"><svg class="ic"><use href="#i-close"></use></svg></button>
    </div>
    <form data-form="start-time">
      <div class="modal-body">
        <div class="field"><label>Время начала</label><input type="time" name="time" value="${fallback}" required></div>
        <p class="hint">Если вы пришли раньше и забыли нажать — укажите фактическое время. Часы и заработок посчитаются с него.</p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-act="modal-close">Отмена</button>
        <button type="submit" class="btn btn-primary">Начать смену</button>
      </div>
    </form>`,
  { title: 'Время начала' });
}

function addShot(type, date = null, patient = null) {
  const price = type === 'klt' ? state.settings.priceKlt : state.settings.priceRvg;
  const name = String(patient != null ? patient : ui.patient || '').trim().slice(0, 60);
  let ts;
  if (date) {
    const d = parseDay(date);
    if (date === todayISO()) {
      const now = new Date();
      d.setHours(now.getHours(), now.getMinutes(), 0, 0);
    } else {
      d.setHours(12, 0, 0, 0);
    }
    ts = d.toISOString();
  } else {
    ts = new Date().toISOString();
  }
  state.shots.push({ id: uid(), ts, type, price, patient: name });
  save();
  render();

  const wrap = document.querySelector(`[data-shot-wrap="${type}"]`);
  if (wrap) {
    wrap.classList.remove('bump');
    void wrap.offsetWidth;
    wrap.classList.add('bump');
  }
  if (navigator.vibrate) navigator.vibrate(8);
  toast(`${type === 'klt' ? 'КЛКТ' : 'РВГ'} +1${name ? ` · ${name}` : ''} · ${money(price)}`);
}

async function finishShift() {
  const a = state.activeShift;
  if (!a) return;
  const now = new Date();
  const elapsed = activeElapsed(now.getTime());
  if (elapsed < 5 * 60000) {
    const ok = await askConfirm({
      title: 'Смена короче 5 минут',
      text: 'Точно завершить? Запись всё равно сохранится в истории.',
      confirm: 'Завершить',
      danger: false,
    });
    if (!ok) return;
  }

  const startD = new Date(a.start);
  const breakMs = (a.breaks || []).reduce((sum, b) => {
    const bs = new Date(b.start).getTime();
    const be = b.end ? new Date(b.end).getTime() : now.getTime();
    return sum + Math.max(0, be - bs);
  }, 0);

  const shift = {
    id: uid(),
    date: isoDate(startD),
    start: `${pad2(startD.getHours())}:${pad2(startD.getMinutes())}`,
    end: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
    breakMin: Math.round(breakMs / 60000),
    rate: Number(a.rate) || state.settings.hourlyRate,
    note: '',
  };

  state.shifts.push(shift);
  state.activeShift = null;
  save();
  render(true);
  toast(`Смена сохранена · ${fmtH(shiftHours(shift))} · ${money(shiftMoney(shift))}`);
}

async function deleteShift(id, day = null) {
  const s = state.shifts.find((x) => x.id === id);
  if (!s) return;
  const ok = await askConfirm({
    title: 'Удалить смену?',
    text: `${dateLabel(s.date)} · ${s.start}–${s.end} · ${fmtH(shiftHours(s))}. Действие нельзя отменить.`,
    confirm: 'Удалить',
  });
  if (!ok) { if (day) openDayModal(day); return; }
  state.shifts = state.shifts.filter((x) => x.id !== id);
  save();
  render();
  if (day) openDayModal(day); else toast('Смена удалена');
}

async function deleteOrder(id) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return;
  const ok = await askConfirm({
    title: 'Удалить заказ?',
    text: `«${o.name}» · ${money(o.qty * o.price)}. Действие нельзя отменить.`,
    confirm: 'Удалить',
  });
  if (!ok) return;
  state.orders = state.orders.filter((x) => x.id !== id);
  save();
  render();
  toast('Заказ удалён');
}

async function deleteShot(id, day = null) {
  const s = state.shots.find((x) => x.id === id);
  if (!s) return;
  const ok = await askConfirm({
    title: 'Удалить снимок?',
    text: `${s.type === 'klt' ? 'КЛКТ' : 'РВГ'} · ${fmtDateTime(s.ts)} · ${money(s.price)}`,
    confirm: 'Удалить',
  });
  if (!ok) { if (day) openDayModal(day); return; }
  state.shots = state.shots.filter((x) => x.id !== id);
  save();
  render();
  if (day) openDayModal(day); else toast('Снимок удалён');
}

function setOrderStage(id, stage) {
  const o = state.orders.find((x) => x.id === id);
  if (!o || !['work', 'done'].includes(stage) || o.stage === stage) return;
  o.stage = stage;
  save();
  render();
  toast(stage === 'done' ? 'Напечатано' : 'В работе');
}

function setOrderPaid(id, paid) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return;
  if (paid) {
    if (o.paid) return;
    o.paid = true;
    o.paidAt = new Date().toISOString();
  } else {
    if (!o.paid) return;
    o.paid = false;
    o.paidAt = null;
  }
  save();
  render();
  if (paid) {
    confetti();
    toast(`Оплачено · ${money(o.qty * o.price)}`);
  } else {
    toast('Оплата отменена');
  }
}

function exportData() {
  const payload = JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dentpulse-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast('Копия данных скачана');
}

async function importData(file) {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') throw new Error('bad shape');
    if (!Array.isArray(parsed.shifts) && !Array.isArray(parsed.shots) && !Array.isArray(parsed.orders)) {
      throw new Error('not a dentpulse backup');
    }
    const ok = await askConfirm({
      title: 'Заменить данные?',
      text: 'Текущие записи будут заменены содержимым файла. Рекомендуем сначала скачать копию.',
      confirm: 'Загрузить',
      danger: false,
    });
    if (!ok) return;
    state = normalizeState(parsed);
    save();
    applyTheme();
    render(true);
    toast('Данные восстановлены');
  } catch (err) {
    console.error(err);
    toast('Не удалось прочитать файл копии', 'err');
  }
}

async function loadDemo() {
  const ok = await askConfirm({
    title: 'Загрузить демо-данные?',
    text: 'Текущие записи будут заменены примером за последние семь недель. Это удобно, чтобы освоиться.',
    confirm: 'Загрузить демо',
    danger: false,
  });
  if (!ok) return;
  const keepRole = state.settings.role;
  state = demoState();
  state.settings.role = keepRole;
  demoMode = false;
  save();
  applyTheme();
  ui.month = currentYm();
  render(true);
  toast('Демо-данные загружены');
}

async function clearRecords() {
  const ok = await askConfirm({
    title: 'Очистить все записи?',
    text: 'Смены, снимки и заказы будут удалены. Настройки и ставки останутся. Сначала лучше скачать копию.',
    confirm: 'Очистить',
  });
  if (!ok) return;
  state.shifts = [];
  state.shots = [];
  state.orders = [];
  state.activeShift = null;
  save();
  render(true);
  toast('Все записи удалены');
}

/* ---------- формы ---------- */

document.addEventListener('submit', (e) => {
  const form = e.target;
  if (!(form instanceof HTMLFormElement) || !form.dataset.form) return;
  e.preventDefault();
  const kind = form.dataset.form;

  if (kind === 'start-time') {
    const fd = new FormData(form);
    const time = normTime(fd.get('time'), '');
    if (!time) { toast('Укажите время начала', 'err'); return; }
    const [h, m] = time.split(':').map(Number);
    const when = new Date();
    when.setHours(h, m, 0, 0);
    if (when.getTime() > Date.now()) { toast('Это время ещё не наступило', 'err'); return; }
    closeModal();
    startShiftAt(when);
    return;
  }

  if (kind === 'shift') {
    const fd = new FormData(form);
    const id = String(fd.get('id') || '');
    const date = String(fd.get('date') || '');
    const start = String(fd.get('start') || '');
    const end = String(fd.get('end') || '');
    const breakMin = Math.max(0, num(fd.get('breakMin')));
    const rate = Math.max(0, num(fd.get('rate')));
    const note = String(fd.get('note') || '').slice(0, 120);
    const returnDay = String(fd.get('returnDay') || '');

    if (!date || !start || !end) { toast('Заполните дату и время', 'err'); return; }
    if (start === end) { toast('Начало и конец совпадают', 'err'); return; }
    if (breakMin > 600) { toast('Перерыв слишком длинный', 'err'); return; }

    if (id) {
      const s = state.shifts.find((x) => x.id === id);
      if (s) Object.assign(s, { date, start, end, breakMin, rate, note });
    } else {
      state.shifts.push({ id: uid(), date, start, end, breakMin, rate, note });
    }
    save();
    closeModal();
    render();
    toast(id ? 'Смена обновлена' : 'Смена добавлена');
    if (returnDay) openDayModal(returnDay);
    return;
  }

  if (kind === 'active-start') {
    const fd = new FormData(form);
    const date = String(fd.get('date') || '');
    const time = String(fd.get('time') || '');
    if (!date || !time) return;
    const next = new Date(`${date}T${time}:00`);
    if (Number.isNaN(next.getTime())) { toast('Некорректная дата', 'err'); return; }
    if (next.getTime() > Date.now()) { toast('Начало не может быть в будущем', 'err'); return; }
    const firstBreak = (state.activeShift.breaks || [])[0];
    if (firstBreak && next.getTime() > new Date(firstBreak.start).getTime()) {
      toast('Начало не может быть позже перерыва', 'err');
      return;
    }
    state.activeShift.start = next.toISOString();
    save();
    closeModal();
    render();
    toast('Время начала обновлено');
    return;
  }

  if (kind === 'order') {
    const fd = new FormData(form);
    const id = String(fd.get('id') || '');
    const name = String(fd.get('name') || '').trim();
    const patient = String(fd.get('patient') || '').trim();
    const date = String(fd.get('date') || todayISO());
    const stage = String(fd.get('stage') || 'work') === 'done' ? 'done' : 'work';
    const paidWanted = String(fd.get('paid') || '0') === '1';
    const selfMade = String(fd.get('selfMade') || '') === '1';
    const qty = Math.max(1, num(fd.get('qty'), 1));
    const price = Math.max(0, num(fd.get('price')));
    const note = String(fd.get('note') || '').slice(0, 160);
    const returnDay = String(fd.get('returnDay') || '');
    if (!name) { toast('Укажите название работы', 'err'); return; }

    const nowIso = new Date().toISOString();
    if (id) {
      const o = state.orders.find((x) => x.id === id);
      if (o) {
        const paidAt = paidWanted ? (o.paid && o.paidAt ? o.paidAt : nowIso) : null;
        Object.assign(o, { name, patient, date, stage, paid: paidWanted, paidAt, selfMade, qty, price, note });
      }
    } else {
      state.orders.push({
        id: uid(), name, patient, date, stage,
        paid: paidWanted, paidAt: paidWanted ? nowIso : null,
        selfMade, qty, price, note, createdAt: nowIso,
      });
    }
    save();
    closeModal();
    render();
    toast(id ? 'Заказ обновлён' : `Заказ добавлен · ${money(qty * price)}`);
    if (returnDay) openDayModal(returnDay);
    return;
  }

  if (kind === 'shot') {
    const fd = new FormData(form);
    const id = String(fd.get('id') || '');
    const type = String(fd.get('type') || 'klt');
    const patient = String(fd.get('patient') || '').trim().slice(0, 60);
    const date = String(fd.get('date') || '');
    const time = String(fd.get('time') || '');
    const price = Math.max(0, num(fd.get('price')));
    const returnDay = String(fd.get('returnDay') || '');
    if (!['klt', 'rvg'].includes(type)) { toast('Выберите тип снимка', 'err'); return; }
    if (!date || !time) { toast('Укажите дату и время', 'err'); return; }
    const when = new Date(`${date}T${time}:00`);
    if (Number.isNaN(when.getTime())) { toast('Некорректная дата или время', 'err'); return; }

    if (id) {
      const shot = state.shots.find((x) => x.id === id);
      if (shot) Object.assign(shot, { ts: when.toISOString(), type, patient, price });
    } else {
      state.shots.push({ id: uid(), ts: when.toISOString(), type, patient, price });
      if (date === todayISO()) ui.patient = patient;
    }
    save();
    closeModal();
    render();
    toast(id ? 'Снимок обновлён' : `${type === 'klt' ? 'КЛКТ' : 'РВГ'} +1${patient ? ` · ${patient}` : ''} · ${money(price)}`);
    if (returnDay) openDayModal(returnDay);
    return;
  }

  if (kind === 'settings') {
    const fd = new FormData(form);
    const st = state.settings;
    st.userName = String(fd.get('userName') || '').trim().slice(0, 30);
    st.currency = String(fd.get('currency') || '₽').trim().slice(0, 4) || '₽';
    st.hourlyRate = Math.max(0, num(fd.get('hourlyRate')));
    st.priceKlt = Math.max(0, num(fd.get('priceKlt')));
    st.priceRvg = Math.max(0, num(fd.get('priceRvg')));
    st.goalHours = Math.max(1, num(fd.get('goalHours'), 160));
    st.goalMoney = Math.max(0, num(fd.get('goalMoney')));
    st.usualStart = normTime(fd.get('usualStart'), st.usualStart || '09:00');
    st.role = BUILD_MODE === 'assistant' ? 'assistant' : (String(fd.get('role') || 'assistant') === 'both' ? 'both' : 'assistant');
    save();
    if (!canView(ui.view)) ui.view = 'overview';
    render();
    syncHash();
    toast('Настройки сохранены');
    return;
  }

  if (kind === 'preset') {
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    const price = Math.max(0, num(fd.get('price')));
    if (!name) { toast('Введите название', 'err'); return; }
    state.settings.presets.push({ id: uid(), name: name.slice(0, 60), price });
    save();
    render();
    toast('Шаблон добавлен');
    return;
  }

  if (kind === 'onboarding') {
    const fd = new FormData(form);
    const st = state.settings;
    st.userName = String(fd.get('userName') || '').trim().slice(0, 30);
    st.hourlyRate = Math.max(0, num(fd.get('hourlyRate'), st.hourlyRate));
    st.priceKlt = Math.max(0, num(fd.get('priceKlt'), st.priceKlt));
    st.priceRvg = Math.max(0, num(fd.get('priceRvg'), st.priceRvg));
    st.role = BUILD_MODE === 'assistant' ? 'assistant' : (String(fd.get('role') || 'assistant') === 'both' ? 'both' : 'assistant');
    st.onboarded = true;
    save();
    closeModal();
    render(true);
    syncHash();
    toast('Готово! Можно работать');
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'patientInput') {
    ui.patient = String(e.target.value || '').slice(0, 60);
    const clear = document.querySelector('[data-act="clear-patient"]');
    if (clear) clear.hidden = !ui.patient.trim();
    return;
  }
  const shiftForm = e.target.closest('form[data-form="shift"]');
  if (shiftForm) updateShiftTotal(shiftForm);
  const orderForm = e.target.closest('form[data-form="order"]');
  if (orderForm) updateOrderTotal(orderForm);
});

document.addEventListener('change', (e) => {
  if (e.target.dataset && e.target.dataset.report) {
    const key = e.target.dataset.report;
    if (key === 'from') ui.reportFrom = e.target.value;
    if (key === 'to') ui.reportTo = e.target.value;
    render();
    return;
  }
  const shotForm = e.target.closest('form[data-form="shot"]');
  if (shotForm && e.target.name === 'type') {
    const price = shotForm.querySelector('input[name="price"]');
    if (price) price.value = e.target.value === 'klt' ? state.settings.priceKlt : state.settings.priceRvg;
  }
  if (e.target.id === 'importFile' && e.target.files && e.target.files[0]) {
    importData(e.target.files[0]);
    e.target.value = '';
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalRoot.firstElementChild) {
    closeModal();
  }
});

/* ---------- клики ---------- */

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (el.tagName === 'A') e.preventDefault();
  const act = el.dataset.act;

  switch (act) {
    case 'nav':
      closeModal();
      if (!canView(el.dataset.view)) return;
      ui.view = el.dataset.view;
      ui.filter = 'all';
      render(true);
      syncHash();
      window.scrollTo(0, 0);
      break;

    case 'nav-shift':
      closeModal();
      ui.view = 'shift';
      render(true);
      syncHash();
      window.scrollTo(0, 0);
      break;

    case 'open-year':
      closeModal();
      ui.view = 'year';
      render(true);
      syncHash();
      window.scrollTo(0, 0);
      break;

    case 'year-back':
      ui.view = 'overview';
      render(true);
      syncHash();
      window.scrollTo(0, 0);
      break;

    case 'share-year':
      shareYearPostcard(new Date().getFullYear());
      break;

    case 'download-year':
      downloadYearPostcard(new Date().getFullYear());
      break;

    case 'month-prev':
      shiftMonth(-1);
      render(true);
      break;

    case 'month-next':
      shiftMonth(1);
      render(true);
      break;

    case 'month-now':
      ui.month = currentYm();
      render(true);
      break;

    case 'toggle-theme':
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      save();
      updateChrome();
      break;

    case 'set-theme':
      state.settings.theme = el.dataset.theme;
      applyTheme();
      save();
      render();
      break;

    case 'set-accent':
      state.settings.accent = el.dataset.accent;
      applyTheme();
      save();
      render();
      break;

    case 'set-winter': {
      const mode = ['auto', 'on', 'off'].includes(el.dataset.mode) ? el.dataset.mode : 'auto';
      state.settings.winterMode = mode;
      applyTheme();
      save();
      render();
      toast(mode === 'off' ? 'Зимнее оформление выключено' : 'Зимнее оформление обновлено');
      break;
    }

    case 'start-shift':
      startShiftAt(new Date());
      break;

    case 'start-now':
      startShiftAt(new Date());
      break;

    case 'start-usual':
      startWithUsual();
      break;

    case 'open-start-time':
      openStartTimeModal();
      break;

    case 'pause-shift':
      if (!state.activeShift || isPaused()) return;
      state.activeShift.breaks = state.activeShift.breaks || [];
      state.activeShift.breaks.push({ start: new Date().toISOString(), end: null });
      save();
      render();
      toast('Перерыв пошёл');
      break;

    case 'resume-shift': {
      if (!state.activeShift) return;
      const open = (state.activeShift.breaks || []).find((b) => !b.end);
      if (!open) return;
      open.end = new Date().toISOString();
      save();
      render();
      toast('Смена продолжается');
      break;
    }

    case 'finish-shift':
      finishShift();
      break;

    case 'edit-active-start':
      openActiveStartModal();
      break;

    case 'open-shift':
      openShiftModal();
      break;

    case 'edit-shift':
      openShiftModal(el.dataset.id, el.dataset.day ? { returnDay: el.dataset.day } : {});
      break;

    case 'delete-shift':
      deleteShift(el.dataset.id, el.dataset.day || null);
      break;

    case 'shot-add':
      addShot(el.dataset.type, el.dataset.date || null, ui.patient);
      break;

    case 'quick-shot':
      closeModal();
      openShotModal({ type: el.dataset.type, patient: ui.patient });
      break;

    case 'day-shot':
      openShotModal({ type: el.dataset.type, date: el.dataset.date, returnDay: el.dataset.date });
      break;

    case 'edit-shot':
      openShotModal({ id: el.dataset.id, returnDay: el.dataset.day || '' });
      break;

    case 'clear-patient':
      ui.patient = '';
      render();
      setTimeout(() => document.getElementById('patientInput')?.focus(), 60);
      break;

    case 'undo-shot': {
      if (!state.shots.length) { toast('Снимков ещё нет'); return; }
      const last = [...state.shots].sort((a, b) => new Date(b.ts) - new Date(a.ts))[0];
      state.shots = state.shots.filter((s) => s.id !== last.id);
      save();
      render();
      toast(`Удалён снимок ${fmtDateTime(last.ts)}${last.patient ? ` · ${last.patient}` : ''}`);
      break;
    }

    case 'delete-shot':
      deleteShot(el.dataset.id, el.dataset.day || null);
      break;

    case 'open-order':
      if (!isTech()) return;
      openOrderModal();
      break;

    case 'quick-order':
      if (!isTech()) return;
      closeModal();
      openOrderModal();
      break;

    case 'edit-order':
      openOrderModal(el.dataset.id);
      break;

    case 'delete-order':
      deleteOrder(el.dataset.id);
      break;

    case 'order-stage':
      setOrderStage(el.dataset.id, el.dataset.stage);
      break;

    case 'order-paid':
      setOrderPaid(el.dataset.id, el.dataset.paid === '1');
      break;

    case 'preset-pick': {
      const form = el.closest('form');
      if (!form) return;
      form.elements.name.value = el.dataset.name;
      form.elements.price.value = el.dataset.price;
      updateOrderTotal(form);
      break;
    }

    case 'preset-delete': {
      state.settings.presets = state.settings.presets.filter((p) => p.id !== el.dataset.id);
      save();
      render();
      toast('Шаблон удалён');
      break;
    }

    case 'quick-add':
      openQuickModal();
      break;

    case 'quick-start':
      closeModal();
      startShiftAt(new Date());
      if (state.activeShift) {
        ui.view = 'shift';
        render(true);
        syncHash();
        window.scrollTo(0, 0);
      }
      break;

    case 'open-day':
      openDayModal(el.dataset.date);
      break;

    case 'day-add-shift':
      openShiftModal(null, { date: el.dataset.date, returnDay: el.dataset.date });
      break;

    case 'day-add-order':
      if (!isTech()) return;
      openOrderModal(null, { date: el.dataset.date, returnDay: el.dataset.date });
      break;

    case 'report-preset': {
      const preset = el.dataset.preset;
      const now = new Date();
      if (preset === 'current') {
        ui.reportFrom = startOfMonth(currentYm());
        ui.reportTo = endOfMonth(currentYm());
      } else if (preset === 'prev') {
        const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const ym = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
        ui.reportFrom = startOfMonth(ym);
        ui.reportTo = endOfMonth(ym);
      } else if (preset === '7') {
        const start = new Date(now);
        start.setDate(start.getDate() - 6);
        ui.reportFrom = isoDate(start);
        ui.reportTo = isoDate(now);
      }
      render();
      break;
    }

    case 'download-report':
      downloadReport();
      break;

    case 'copy-report':
      copyReport();
      break;

    case 'share-report':
      shareReport();
      break;

    case 'modal-close':
      closeModal();
      break;

    case 'skip-onboarding':
      state.settings.onboarded = true;
      save();
      closeModal();
      toast('Можно настроить позже в разделе «Настройки»');
      break;

    case 'filter':
      ui.filter = el.dataset.filter;
      render();
      break;

    case 'export':
      exportData();
      break;

    case 'import':
      $('#importFile')?.click();
      break;

    case 'demo':
      loadDemo();
      break;

    case 'clear':
      clearRecords();
      break;

    case 'install':
      if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt = null;
      }
      break;

    default:
      break;
  }
});

/* ---------- конфетти ---------- */

function confetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = $('#fx');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const css = getComputedStyle(document.documentElement);
  const colors = [
    css.getPropertyValue('--accent').trim(),
    css.getPropertyValue('--accent-2').trim(),
    '#ffc46b',
    '#ffffff',
  ].filter(Boolean);

  const parts = Array.from({ length: 80 }, () => ({
    x: window.innerWidth / 2 + (Math.random() - 0.5) * 160,
    y: window.innerHeight * 0.34,
    vx: (Math.random() - 0.5) * 10,
    vy: -Math.random() * 10 - 3,
    g: 0.34,
    r: Math.random() * 4 + 2,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.36,
    c: colors[Math.floor(Math.random() * colors.length)],
    life: 1,
  }));

  let prev = performance.now();
  let raf = 0;

  function frame(now) {
    const dt = Math.min(32, now - prev) / 16;
    prev = now;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    let alive = false;

    for (const p of parts) {
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.life -= 0.008 * dt;
      if (p.life <= 0) continue;
      if (p.y < window.innerHeight + 30) alive = true;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.r, -p.r, p.r * 2, p.r * 2.4);
      ctx.restore();
    }

    if (alive) raf = requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }

  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
}

/* ---------- тосты ---------- */

function toast(message, type = 'ok') {
  const root = $('#toastRoot');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast ${type === 'err' ? 'err' : ''}`;
  node.innerHTML = `<svg class="ic ic-16"><use href="#i-${type === 'err' ? 'info' : 'check'}"></use></svg><span>${esc(message)}</span>`;
  root.appendChild(node);
  setTimeout(() => {
    node.classList.add('is-out');
    setTimeout(() => node.remove(), 240);
  }, 2600);
}

/* ---------- демо-данные ---------- */

function demoState() {
  const st = defaultState();
  st.settings.userName = 'Аня';
  st.settings.onboarded = true;
  st.settings.role = 'both';

  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 48);
  start.setHours(12, 0, 0, 0);

  const surnames = ['Орлова', 'Ким', 'Савельев', 'Морозова', 'Ли', 'Ковалёв', 'Петрова', 'Чен', 'Волков', 'Белова', 'Харитонова', 'Будилова', 'Лесникова', 'Ступина'];
  const notes = ['', '', '', 'подмена', 'вторая смена', ''];

  for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    const dow = d.getDay();
    const iso = isoDate(d);
    if (dow === 0) continue;
    if (dow === 6 && Math.random() < 0.55) continue;

    const shortDay = dow === 3;
    const endHour = shortDay ? 14 : (dow === 5 ? 17 : 18);
    if (iso !== todayISO()) {
      st.shifts.push({
        id: uid(),
        date: iso,
        start: '09:00',
        end: `${pad2(endHour)}:00`,
        breakMin: shortDay ? 0 : 60,
        rate: 450,
        note: notes[Math.floor(Math.random() * notes.length)],
      });
    }

    const klt = Math.random() < 0.5 ? 0 : Math.floor(Math.random() * 4);
    const rvg = Math.floor(Math.random() * 6);
    for (let i = 0; i < klt; i += 1) {
      const ts = new Date(d);
      ts.setHours(10 + Math.floor(Math.random() * 6), Math.floor(Math.random() * 60));
      st.shots.push({
        id: uid(), ts: ts.toISOString(), type: 'klt', price: 250,
        patient: Math.random() < 0.15 ? '' : surnames[Math.floor(Math.random() * surnames.length)],
      });
    }
    for (let i = 0; i < rvg; i += 1) {
      const ts = new Date(d);
      ts.setHours(9 + Math.floor(Math.random() * 7), Math.floor(Math.random() * 60));
      st.shots.push({
        id: uid(), ts: ts.toISOString(), type: 'rvg', price: 150,
        patient: Math.random() < 0.15 ? '' : surnames[Math.floor(Math.random() * surnames.length)],
      });
    }
  }

  const presetNames = [
    ['Хирургический шаблон', 1500],
    ['Навигационный шаблон', 2200],
    ['Шаблон под имплант', 1800],
    ['Каппа / ретейнер', 900],
  ];

  // Сегодняшняя смена «идёт» — чтобы сразу было видно живой таймер.
  const now = new Date();
  const startToday = new Date(now);
  startToday.setHours(9, 0, 0, 0);
  if (startToday > now) startToday.setTime(now.getTime() - 90 * 60000);
  const breaks = [];
  if (now.getHours() > 14 || (now.getHours() === 14 && now.getMinutes() >= 15)) {
    const breakStart = new Date(now);
    breakStart.setHours(13, 0, 0, 0);
    const breakEnd = new Date(now);
    breakEnd.setHours(13, 45, 0, 0);
    breaks.push({ start: breakStart.toISOString(), end: breakEnd.toISOString() });
  }
  st.activeShift = { start: startToday.toISOString(), rate: 450, breaks };

  for (let i = 0; i < 16; i += 1) {
    const dt = new Date(today);
    dt.setDate(dt.getDate() - Math.floor(Math.random() * 34) - 1);
    const preset = presetNames[Math.floor(Math.random() * presetNames.length)];
    const stage = i < 7 ? (i < 3 ? 'work' : 'done') : 'done';
    const paid = i >= 7;
    const createdAt = new Date(dt.getTime() + 10 * 3600000).toISOString();
    st.orders.push({
      id: uid(),
      name: preset[0],
      patient: `${surnames[Math.floor(Math.random() * surnames.length)]} ${String.fromCharCode(1040 + Math.floor(Math.random() * 32))}.`,
      date: isoDate(dt),
      qty: Math.random() < 0.2 ? 2 : 1,
      price: preset[1],
      stage,
      paid,
      paidAt: paid ? createdAt : null,
      selfMade: Math.random() < 0.4,
      note: '',
      createdAt,
    });
  }

  return st;
}

/* ---------- PWA ---------- */

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  if (ui.view === 'settings') render();
});

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW:', err));
  });
}

/* ---------- рендеры ---------- */

const VIEWS = {
  overview: renderOverview,
  shift: renderShift,
  shots: renderShots,
  templates: renderTemplates,
  report: renderReport,
  year: renderYear,
  settings: renderSettings,
};

/* ---------- старт ---------- */

function syncHash() {
  try {
    history.replaceState(null, '', `#${ui.view}`);
  } catch (err) { /* file:// может запрещать */ }
}

const hashView = location.hash.replace('#', '');
if (canView(hashView)) ui.view = hashView;

let renderedDay = todayISO();

if (demoMode) {
  state = demoState();
}
applyTheme();
render();
updateChrome();
syncHash();
setInterval(tick, 1000);
setInterval(() => {
  if (todayISO() !== renderedDay) {
    renderedDay = todayISO();
    render();
  }
}, 30000);
registerSW();

if (!demoMode && BUILD_MODE !== 'assistant' && !state.settings.onboarded) {
  setTimeout(openOnboarding, 350);
}

window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY) return;
  const next = loadState();
  if (next) {
    state = next;
    applyTheme();
    render();
  }
});

window.addEventListener('hashchange', () => {
  const next = location.hash.replace('#', '');
  if (next !== ui.view && canView(next)) {
    ui.view = next;
    render(true);
    window.scrollTo(0, 0);
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.activeShift) {
    render();
  }
});
