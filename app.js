/* 今日有鱼 - 界面与数据 */
(function () {
  'use strict';

  const S = window.Scheduler;
  const STORE_KEY = 'autoplan.v2';
  const AI_KEY = 'autoplan.ai.v1';
  const PREFS_KEY = 'autoplan.prefs.v1';
  const MIN = 60000;
  const DAY = 86400000;
  const PRIORITY_LABEL = { 1: '低优先', 2: '中优先', 3: '高优先' };
  const DEFAULT_AI = { enabled: false, baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', key: '' };
  const THEMES = [
    { id: 'ocean', name: '海蓝', swatch: '#2B5F8E' },
    { id: 'forest', name: '森林', swatch: '#2F6B57' },
    { id: 'violet', name: '紫藤', swatch: '#6B4E9B' },
    { id: 'clay', name: '赤陶', swatch: '#B05B3B' },
    { id: 'graphite', name: '石墨', swatch: '#434B46' }
  ];
  const DEFAULT_PREFS = { theme: 'ocean', mode: 'auto' };
  const ICON = {
    check: '<svg class="ico" viewBox="0 0 24 24"><path d="M5 12.5l4.3 4.3L19 7"/></svg>',
    calendar: '<svg class="ico" viewBox="0 0 24 24"><rect x="3.5" y="5.5" width="17" height="15" rx="4"/><path d="M8 3.5v4M16 3.5v4M3.5 10.5h17"/><path d="M9 15.5l2.2 2.2 4-4.4"/></svg>',
    list: '<svg class="ico" viewBox="0 0 24 24"><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01M9 6.5h11M9 12h11M9 17.5h11"/></svg>',
    chevL: '<svg class="ico" viewBox="0 0 24 24"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg>',
    chevR: '<svg class="ico" viewBox="0 0 24 24"><path d="M9.5 5.5 16 12l-6.5 6.5"/></svg>',
    search: '<svg class="ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>'
  };

  let state = null;
  let conflicts = {};
  let undoStack = [];
  let tab = 'today';
  let taskMode = 'open';
  let taskQuery = '';
  let doneLimit = 30;
  const DONE_PAGE = 30;
  let editingId = null;
  let courseSheetOpen = false;
  let selDay = null;
  let followToday = true;
  let aiCfg = loadAI();
  let prefs = loadPrefs();
  let noticeTimers = [];
  let lastPlanAt = 0;
  let toastTimer = null;
  let toastAction = null;
  let sheetLastFocus = null;
  const aiNativePending = {};
  let aiNativeSeq = 0;
  const APP_VERSION = '1.3';

  /* ------------------------------ 工具 ------------------------------ */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function uid(prefix) { return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function startOfDay(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function clampInt(v, min, max, dflt) {
    v = Number(v); if (!Number.isFinite(v)) v = dflt;
    return Math.min(max, Math.max(min, Math.round(v)));
  }
  function tsOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function fmtTime(ts) { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function fmtDur(min) {
    min = Math.max(0, Math.round(Number(min) || 0));
    const h = Math.floor(min / 60), m = min % 60;
    if (h && m) return h + '小时' + m + '分钟';
    if (h) return h + '小时';
    return m + '分钟';
  }
  function fmtMD(ts) {
    const d = new Date(ts);
    const y = new Date().getFullYear();
    return (d.getFullYear() !== y ? d.getFullYear() + '年' : '') + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function fmtDeadline(ts) {
    if (ts == null) return '';
    const d = new Date(ts);
    const base = fmtMD(ts);
    if (d.getHours() === 23 && d.getMinutes() === 59) return base;
    return base + ' ' + fmtTime(ts);
  }
  function weekLabel(ts) { return '周' + '日一二三四五六'[new Date(ts).getDay()]; }
  function dayTitle(ts) {
    const diff = Math.round((startOfDay(ts) - startOfDay(Date.now())) / DAY);
    if (diff === 0) return '今天';
    if (diff === 1) return '明天';
    if (diff === 2) return '后天';
    if (diff === -1) return '昨天';
    return weekLabel(ts);
  }
  function relativeLabel(ts) { return dayTitle(ts); }
  function toDateInput(ts) {
    if (ts == null) return '';
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function toTimeInput(ts) {
    if (ts == null) return '';
    const d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function inputsToTs(dateStr, timeStr, defH, defM) {
    if (!dateStr) return null;
    const p = dateStr.split('-').map(Number);
    let h = defH, m = defM;
    if (timeStr) { const q = timeStr.split(':').map(Number); h = q[0]; m = q[1]; }
    return new Date(p[0], p[1] - 1, p[2], h, m, 0, 0).getTime();
  }
  function dateStamp() {
    const d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }
  function taskById(id) { return state.tasks.find((t) => t.id === id); }
  function remainingOf(t) { return Math.max(0, (Number(t.minutes) || 0) - (Number(t.doneMinutes) || 0)); }
  function timeStrOk(v) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ''));
    if (!m) return false;
    return Number(m[1]) >= 0 && Number(m[1]) <= 23 && Number(m[2]) >= 0 && Number(m[2]) <= 59;
  }
  function padTime(v) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ''));
    return m ? pad2(Number(m[1])) + ':' + m[2] : String(v || '');
  }
  function timeToMs(v) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || ''));
    return m ? (Number(m[1]) * 60 + Number(m[2])) * MIN : NaN;
  }
  function defaultPeriodTimes() {
    return S.DEFAULT_PERIOD_TIMES.map((p) => ({ start: p.start, end: p.end }));
  }
  function normalizePeriodTimes(list) {
    const base = defaultPeriodTimes();
    if (!Array.isArray(list)) return base;
    return base.map((d, i) => {
      const p = list[i];
      if (!p || !timeStrOk(p.start) || !timeStrOk(p.end)) return d;
      const a = padTime(p.start), b = padTime(p.end);
      return timeToMs(b) > timeToMs(a) ? { start: a, end: b } : d;
    });
  }
  function normalizeFixed(f) {
    if (!f || !f.title || !Array.isArray(f.days)) return null;
    const days = Array.from(new Set(f.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)));
    if (!days.length) return null;
    let weeks = null;
    if (Array.isArray(f.weeks)) {
      const ws = Array.from(new Set(f.weeks.map(Number).filter((w) => Number.isInteger(w) && w >= 1 && w <= 60))).sort((a, b) => a - b);
      if (ws.length) weeks = ws;
    }
    const posInt = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
    return {
      id: f.id || uid('f'),
      title: String(f.title).slice(0, 120),
      days,
      start: timeStrOk(f.start) ? padTime(f.start) : '09:00',
      end: timeStrOk(f.end) ? padTime(f.end) : '18:00',
      kind: f.kind === 'course' ? 'course' : 'fixed',
      periodStart: posInt(f.periodStart),
      periodEnd: posInt(f.periodEnd),
      weeks,
      termStart: tsOrNull(f.termStart),
      room: typeof f.room === 'string' ? f.room.slice(0, 100) : '',
      teacher: typeof f.teacher === 'string' ? f.teacher.slice(0, 100) : ''
    };
  }

  /* ------------------------------ 状态 ------------------------------ */
  function defaultState() {
    return {
      version: 2,
      settings: Object.assign({}, S.DEFAULT_SETTINGS, { periodTimes: defaultPeriodTimes(), lastTermStart: null }),
      fixed: [], tasks: [], blocks: [], createdAt: Date.now()
    };
  }
  function normalizeTask(t) {
    if (!t || !t.title) return null;
    const minutes = clampInt(t.minutes, 5, 1440, 30);
    const status = t.status === 'done' ? 'done' : 'open';
    let done = clampInt(t.doneMinutes == null ? 0 : t.doneMinutes, 0, minutes, 0);
    if (status === 'done') done = minutes;
    return {
      id: t.id || uid('t'),
      title: String(t.title).slice(0, 200),
      minutes,
      deadline: tsOrNull(t.deadline),
      earliest: tsOrNull(t.earliest),
      priority: [1, 2, 3].includes(Number(t.priority)) ? Number(t.priority) : 2,
      splittable: t.splittable !== false,
      fixedStart: tsOrNull(t.fixedStart),
      doneMinutes: done,
      status,
      notes: typeof t.notes === 'string' ? t.notes.slice(0, 1000) : '',
      createdAt: Number.isFinite(Number(t.createdAt)) ? Number(t.createdAt) : Date.now(),
      completedAt: tsOrNull(t.completedAt)
    };
  }
  function normalizeState(s) {
    const out = defaultState();
    if (!s || typeof s !== 'object') return out;
    const st = s.settings || {};
    const timeOk = (v) => /^\d{1,2}:\d{2}$/.test(String(v || ''));
    out.settings = Object.assign({}, S.DEFAULT_SETTINGS, {
      dayStart: timeOk(st.dayStart) ? st.dayStart : S.DEFAULT_SETTINGS.dayStart,
      dayEnd: timeOk(st.dayEnd) ? st.dayEnd : S.DEFAULT_SETTINGS.dayEnd,
      breakMin: clampInt(st.breakMin, 0, 180, 10),
      minChunkMin: clampInt(st.minChunkMin, 5, 240, 30),
      horizonDays: clampInt(st.horizonDays, 1, 60, 14),
      includeWeekends: st.includeWeekends !== false,
      periodTimes: normalizePeriodTimes(st.periodTimes),
      lastTermStart: tsOrNull(st.lastTermStart)
    });
    out.fixed = Array.isArray(s.fixed)
      ? s.fixed.map(normalizeFixed).filter(Boolean)
      : [];
    out.tasks = Array.isArray(s.tasks) ? s.tasks.map(normalizeTask).filter(Boolean) : [];
    out.blocks = Array.isArray(s.blocks)
      ? s.blocks.filter((b) => b && b.id && b.taskId && Number.isFinite(Number(b.start)) && Number.isFinite(Number(b.end)) && Number(b.end) > Number(b.start))
          .map((b) => ({ id: b.id, taskId: b.taskId, start: Number(b.start), end: Number(b.end) }))
      : [];
    out.createdAt = Number.isFinite(Number(s.createdAt)) ? Number(s.createdAt) : Date.now();
    return out;
  }
  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return normalizeState(JSON.parse(raw));
    } catch (err) { console.warn('读取本地数据失败', err); }
    return defaultState();
  }
  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        version: 2, settings: state.settings, fixed: state.fixed,
        tasks: state.tasks, blocks: state.blocks, createdAt: state.createdAt
      }));
    } catch (err) {
      toast('保存失败：' + (err && err.message ? err.message : '存储空间不足'));
    }
  }
  function loadAI() {
    try {
      const raw = localStorage.getItem(AI_KEY);
      if (raw) return Object.assign({}, DEFAULT_AI, JSON.parse(raw));
    } catch (err) { /* ignore */ }
    return Object.assign({}, DEFAULT_AI);
  }
  function persistAI() {
    try { localStorage.setItem(AI_KEY, JSON.stringify(aiCfg)); } catch (err) { /* ignore */ }
  }
  function aiReady() { return !!(aiCfg.enabled && aiCfg.key && aiCfg.baseUrl); }
  function nativeBridge() {
    try {
      const b = window.AndroidBridge;
      if (b && typeof b.setReminders === 'function') return b;
    } catch (err) { /* ignore */ }
    return null;
  }
  function aiUrlInfo(url) {
    try {
      const u = new URL(url);
      const opencode = /(^|\.)opencode\.ai$/i.test(u.hostname);
      return {
        opencode,
        opencodeGo: opencode && /\/go(?:\/|$)/.test(u.pathname)
      };
    } catch (err) {
      return { opencode: false, opencodeGo: false };
    }
  }
  function nativeAiPost(url, headers, body) {
    const bridge = window.AndroidBridge || nativeBridge();
    if (!bridge || typeof bridge.aiPost !== 'function') return Promise.reject(new Error('原生网络桥不可用'));
    return new Promise((resolve, reject) => {
      const id = 'ai_' + (++aiNativeSeq);
      const timer = setTimeout(() => {
        if (aiNativePending[id]) {
          delete aiNativePending[id];
          reject(new Error('请求超时'));
        }
      }, 150000);
      aiNativePending[id] = {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      };
      try {
        bridge.aiPost(url, JSON.stringify(headers), body, id);
      } catch (err) {
        delete aiNativePending[id];
        clearTimeout(timer);
        reject(err);
      }
    });
  }
  window.__onNativeAIResponse = function (id, raw) {
    const pending = aiNativePending[id];
    if (!pending) return;
    delete aiNativePending[id];
    let result = null;
    try { result = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { result = null; }
    if (!result) { pending.reject(new Error('原生 HTTP 返回异常')); return; }
    if (!Number(result.status)) { pending.reject(new Error(result.error || '网络错误')); return; }
    pending.resolve(result);
  };
  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        const theme = THEMES.some((t) => t.id === p.theme) ? p.theme : DEFAULT_PREFS.theme;
        const mode = ['auto', 'light', 'dark'].includes(p.mode) ? p.mode : DEFAULT_PREFS.mode;
        return { theme, mode };
      }
    } catch (err) { /* ignore */ }
    return Object.assign({}, DEFAULT_PREFS);
  }
  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (err) { /* ignore */ }
  }
  const darkMedia = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function applyPrefs() {
    const dark = prefs.mode === 'dark' || (prefs.mode === 'auto' && darkMedia && darkMedia.matches);
    document.documentElement.setAttribute('data-theme', prefs.theme || 'ocean');
    document.documentElement.setAttribute('data-scheme', dark ? 'dark' : 'light');
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute('content', dark ? '#101410' : '#F4F2EC');
    });
    const bridge = nativeBridge();
    if (bridge && typeof bridge.setSystemBars === 'function') {
      try { bridge.setSystemBars(dark ? '#101410' : '#F4F2EC', dark); } catch (err) { /* ignore */ }
    }
  }
  function setTheme(id) {
    if (!THEMES.some((t) => t.id === id)) return;
    prefs.theme = id;
    savePrefs();
    applyPrefs();
    render();
    const t = THEMES.find((x) => x.id === id);
    toast('主题色已切换：' + (t ? t.name : id));
  }

  /* ------------------------------ 排程与撤销 ------------------------------ */
  function runPlan() {
    const res = S.plan(state, Date.now());
    state.blocks = res.blocks;
    conflicts = res.conflicts || {};
    lastPlanAt = Date.now();
    setupReminders();
  }
  function pushUndo() {
    undoStack.push(JSON.stringify({ settings: state.settings, fixed: state.fixed, tasks: state.tasks, blocks: state.blocks }));
    if (undoStack.length > 30) undoStack.shift();
    updateUndoBtn();
  }
  function undo() {
    const snap = undoStack.pop();
    if (!snap) return;
    try {
      const s = JSON.parse(snap);
      state.settings = s.settings; state.fixed = s.fixed; state.tasks = s.tasks; state.blocks = s.blocks;
    } catch (err) { /* ignore */ }
    runPlan(); saveState(); render(); toast('已撤销上一步');
  }
  function updateUndoBtn() {
    const b = $('#undoBtn');
    if (b) b.disabled = undoStack.length === 0;
  }
  function hideToast() {
    const el = $('#toast');
    if (!el) return;
    el.classList.remove('show', 'has-action');
    toastAction = null;
  }
  function toast(msg, action) {
    const el = $('#toast');
    if (!el) return;
    toastAction = action && typeof action.fn === 'function' ? action : null;
    el.innerHTML = `<span class="toast-text">${esc(msg)}</span>${toastAction ? `<button class="toast-action" type="button">${esc(toastAction.label || '撤销')}</button>` : ''}`;
    el.classList.toggle('has-action', !!toastAction);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, toastAction ? 5000 : 2800);
  }

  /* ------------------------------ 提醒 ------------------------------ */
  function setupReminders() {
    noticeTimers.forEach(clearTimeout);
    noticeTimers = [];
    const now = Date.now();
    const bridge = nativeBridge();
    if (bridge) {
      const upcoming = state.blocks
        .filter((b) => b.start > now)
        .sort((a, b) => a.start - b.start)
        .slice(0, 100);
      const list = [];
      for (const b of upcoming) {
        const t = taskById(b.taskId);
        if (!t || t.status === 'done') continue;
        list.push({
          id: b.id, time: b.start,
          title: '该开始了：' + t.title,
          body: fmtTime(b.start) + '–' + fmtTime(b.end) + (t.notes ? '\n' + t.notes : '')
        });
      }
      try { bridge.setReminders(JSON.stringify(list)); } catch (err) { console.warn('同步原生提醒失败', err); }
      return;
    }
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const upcoming = state.blocks
      .filter((b) => b.start > now && b.start - now <= 12 * 3600 * 1000)
      .sort((a, b) => a.start - b.start).slice(0, 40);
    for (const b of upcoming) {
      const delay = b.start - now;
      if (delay > 2147483647) continue;
      noticeTimers.push(setTimeout(() => {
        const t = taskById(b.taskId);
        if (!t || t.status === 'done') return;
        try {
          new Notification('该开始了：' + t.title, {
            body: fmtTime(b.start) + '–' + fmtTime(b.end) + (t.notes ? '\n' + t.notes : ''),
            icon: 'icon-192.png', tag: b.id
          });
        } catch (err) { /* ignore */ }
      }, delay));
    }
  }
  async function enableNotifications() {
    const bridge = nativeBridge();
    if (bridge) {
      try {
        if (typeof bridge.getNotificationStatus === 'function' && bridge.getNotificationStatus() === 'granted') {
          setupReminders(); render(); toast('通知已开启'); return;
        }
        if (typeof bridge.requestNotificationPermission === 'function') {
          toast('请在系统提示中允许通知');
          bridge.requestNotificationPermission();
          return;
        }
      } catch (err) { /* ignore */ }
      toast('无法请求通知权限');
      return;
    }
    if (typeof Notification === 'undefined') { toast('这个浏览器不支持通知'); return; }
    try {
      const p = await Notification.requestPermission();
      if (p === 'granted') { setupReminders(); render(); toast('已开启：App 打开时每段开始时提醒'); }
      else toast('没有获得通知权限');
    } catch (err) { toast('无法开启通知'); }
  }

  /* ------------------------------ 渲染：公共 ------------------------------ */
  function updateHeader() { /* 日期标题已经移入日程页，保留空实现供定时器调用 */ }
  function render() {
    updateHeader();
    $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + tab; });
    const fab = $('#fabAdd');
    if (fab) fab.hidden = tab === 'settings';
    if (tab === 'today') renderToday();
    else if (tab === 'plan') renderPlan();
    else if (tab === 'tasks') renderTasks();
    else renderSettings();
    updateUndoBtn();
  }
  function switchTab(next) {
    tab = next;
    render();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ------------------------------ 渲染：今日 ------------------------------ */
  function blockHTML(b) {
    const t = taskById(b.taskId);
    if (!t || t.status === 'done') return '';
    const now = Date.now();
    const isNow = b.start <= now && b.end > now;
    const dur = Math.round((b.end - b.start) / MIN);
    const isFixed = t.fixedStart != null;
    const rem = remainingOf(t);
    const tags = [];
    if (isFixed) tags.push('固定');
    if (isNow) tags.push('进行中');
    tags.push(fmtDur(dur));
    if (t.priority === 3) tags.push('高优先');
    const cross = startOfDay(b.start) !== startOfDay(b.end) ? '（次日）' : '';
    const title = partialHint(t, dur);
    return `<div class="block prio-${t.priority}${isNow ? ' now' : ''}">
      <div class="btime"><b>${fmtTime(b.start)}</b><span>${fmtTime(b.end)}${cross}</span></div>
      <div class="bbody" data-action="edit-task" data-task="${esc(t.id)}">
        <div class="btitle">${esc(t.title)}</div>
        <div class="bmeta">${esc(tags.join(' · '))}</div>
      </div>
      <button class="check" type="button" data-action="complete-block" data-task="${esc(t.id)}" data-block="${esc(b.id)}" title="${title}" aria-label="${title}">${ICON.check}</button>
    </div>`;
  }
  function partialHint(t, dur) {
    const rem = remainingOf(t);
    if (dur < rem) return '完成这一时段（' + fmtDur(dur) + '）';
    return '完成整个任务';
  }
  function conflictsHTML() {
    const rows = [];
    for (const id of Object.keys(conflicts)) {
      const t = taskById(id);
      if (!t || t.status === 'done') continue;
      const c = conflicts[id] || {};
      rows.push(`<div class="conflict-item">
        <div class="conflict-text"><b>${esc(t.title)}</b><span>${esc(c.reason || '暂时排不下')}${c.shortfallMin ? ' · 还差 ' + fmtDur(c.shortfallMin) : ''}</span></div>
        <button class="btn tiny" type="button" data-action="edit-task" data-task="${esc(t.id)}">调整</button>
      </div>`);
    }
    if (!rows.length) return '';
    return `<section class="conflict-box"><div class="conflict-head">需要处理（${rows.length}）</div>${rows.join('')}</section>`;
  }
  function emptyHTML(title, sub, action) {
    return `<div class="empty card">
      <div class="empty-art"><img src="icon-192.png" alt=""></div>
      <div class="empty-title">${esc(title)}</div>
      <div class="empty-sub">${sub || ''}</div>
      ${action || ''}
    </div>`;
  }
  function courseItems() {
    return state.fixed.filter((f) => f.kind === 'course');
  }
  function fixedItemsForDay(dayStart) {
    const weekday = new Date(dayStart).getDay();
    const out = [];
    for (const ev of state.fixed) {
      if (!ev || !Array.isArray(ev.days) || !ev.days.includes(weekday)) continue;
      if (ev.weeks && ev.weeks.length && ev.termStart != null) {
        const wk = S.weekNumberFor(dayStart, ev.termStart);
        if (wk < 1 || !ev.weeks.includes(wk)) continue;
      }
      const a = timeToMs(ev.start), bRaw = timeToMs(ev.end);
      if (!Number.isFinite(a) || !Number.isFinite(bRaw)) continue;
      const b = bRaw <= a ? bRaw + DAY : bRaw;
      out.push({ ev, start: dayStart + a, end: dayStart + b });
    }
    return out.sort((x, y) => x.start - y.start);
  }
  function fixedBlockHTML(item) {
    const ev = item.ev;
    const isCourse = ev.kind === 'course';
    const cross = startOfDay(item.start) !== startOfDay(item.end) ? '（次日）' : '';
    const meta = [];
    if (isCourse) {
      if (ev.periodStart && ev.periodEnd) {
        meta.push(ev.periodStart === ev.periodEnd ? '第' + ev.periodStart + '节' : ev.periodStart + '-' + ev.periodEnd + '节');
      }
      if (ev.weeks && ev.weeks.length) meta.push(S.formatWeeks(ev.weeks));
      if (ev.room) meta.push(ev.room);
      if (ev.teacher) meta.push(ev.teacher);
    } else {
      meta.push('固定日程');
    }
    return `<div class="fixed-block${isCourse ? ' course' : ''}">
      <div class="btime"><b>${fmtTime(item.start)}</b><span>${fmtTime(item.end)}${cross}</span></div>
      <div class="bbody"${isCourse ? ' data-action="open-courses"' : ''}>
        <div class="btitle">${esc(ev.title)}</div>
        <div class="bmeta">${esc(meta.join(' · ') || (isCourse ? '课程' : '固定日程'))}</div>
      </div>
      <span class="fixed-kind">${isCourse ? '课程' : '固定'}</span>
    </div>`;
  }
  function renderToday() {
    const el = $('#view-today');
    if (!el) return;
    const now = Date.now();
    const today0 = startOfDay(now);
    if (followToday || selDay == null) selDay = today0;
    const sel0 = startOfDay(selDay);
    const isToday = sel0 === today0;
    const selEnd = sel0 + DAY;
    const blocks = state.blocks
      .filter((b) => b.end > sel0 && b.start < selEnd && (!isToday || b.end > now))
      .sort((a, b) => a.start - b.start);
    const fixedItems = fixedItemsForDay(sel0)
      .filter((it) => it.end > sel0 && it.start < selEnd && (!isToday || it.end > now));
    let totalMin = 0;
    for (const b of blocks) totalMin += Math.max(0, Math.min(b.end, selEnd) - Math.max(b.start, isToday ? now : sel0)) / MIN;
    const openCount = state.tasks.filter((t) => t.status !== 'done').length;

    // 周条
    const wdIdx = (new Date(sel0).getDay() + 6) % 7;
    const monday = sel0 - wdIdx * DAY;
    const plannedDays = new Set(state.blocks.filter((b) => b.end > now).map((b) => startOfDay(b.start)));
    const weekHTML = Array.from({ length: 7 }, (_, i) => {
      const d = monday + i * DAY;
      const has = plannedDays.has(d) || (d >= today0 && fixedItemsForDay(d).length > 0);
      return `<button type="button" class="week-day${d === sel0 ? ' selected' : ''}${d === today0 ? ' today' : ''}" data-action="select-day" data-day="${d}" aria-label="${esc(fmtMD(d) + ' ' + weekLabel(d) + (has ? '，有安排' : ''))}">
        <span class="wd">${'一二三四五六日'[i]}</span>
        <span class="wn">${new Date(d).getDate()}</span>
        <span class="dot${has ? ' on' : ''}"></span>
      </button>`;
    }).join('');

    const selDate = new Date(sel0);
    const monthText = (selDate.getFullYear() !== new Date(now).getFullYear() ? selDate.getFullYear() + '年' : '') + (selDate.getMonth() + 1) + '月';
    const rel = relativeLabel(sel0);
    const weekName = weekLabel(sel0);
    const hasFixed = fixedItems.length > 0;
    const summary = isToday
      ? (blocks.length ? `还能安排 <b>${fmtDur(Math.round(totalMin))}</b>` : (hasFixed ? '今天只有课程 / 固定安排' : '今天没有安排了'))
      : (blocks.length ? `已安排 <b>${fmtDur(Math.round(totalMin))}</b>` : (hasFixed ? '只有课程 / 固定安排' : (sel0 > today0 ? '这一天还没有安排' : '这一天没有安排')));
    let nextLine = '';
    if (isToday) {
      const agenda = blocks
        .map((b) => { const t = taskById(b.taskId); return t ? { start: b.start, end: b.end, title: t.title } : null; })
        .filter(Boolean)
        .concat(fixedItems.map((it) => ({ start: it.start, end: it.end, title: it.ev.title })))
        .sort((a, b) => a.start - b.start);
      const active = agenda.find((x) => x.start <= now && x.end > now);
      const next = agenda.find((x) => x.start > now);
      if (active) {
        nextLine = `<div class="date-next live"><span class="next-dot"></span><span class="next-text">正在进行 · ${esc(active.title)}</span><span class="next-time">至 ${fmtTime(active.end)}</span></div>`;
      } else if (next) {
        nextLine = `<div class="date-next"><span class="next-dot"></span><span class="next-text">下一项 · ${esc(next.title)}</span><span class="next-time">${fmtTime(next.start)} 开始</span></div>`;
      }
    }
    const entries = blocks.map((b) => ({ start: b.start, html: blockHTML(b) }))
      .concat(fixedItems.map((it) => ({ start: it.start, html: fixedBlockHTML(it) })))
      .sort((a, b) => a.start - b.start);
    const list = entries.map((e) => e.html).join('');
    const emptyTitle = openCount ? (isToday ? '今天没有安排了' : '这一天没有安排') : '还没有任务';
    const emptySub = openCount
      ? '点击按钮添加任务，也可以先排到别的日子。'
      : '在“任务”页输入一句话，比如“写周报 2小时 周五18点前”。';

    el.innerHTML = `
      <section class="agenda-head">
        <div class="date-tile">
          <span class="date-month">${esc(monthText)}</span>
          <span class="date-day">${selDate.getDate()}</span>
        </div>
        <div class="date-info">
          <div class="date-info-top">
            <span class="date-week">${weekName}</span>
            ${rel !== weekName ? `<span class="date-badge">${rel}</span>` : ''}
          </div>
          <div class="date-summary">${summary}</div>
          ${nextLine}
          ${isToday ? '' : '<button class="linklike" type="button" data-action="go-today">回到今天</button>'}
        </div>
      </section>
      <div class="week-nav">
        <button class="week-arrow" type="button" data-action="prev-week" aria-label="上一周">${ICON.chevL}</button>
        <div class="week-strip">${weekHTML}</div>
        <button class="week-arrow" type="button" data-action="next-week" aria-label="下一周">${ICON.chevR}</button>
      </div>
      ${conflictsHTML()}
      <div class="section-head"><h2>${isToday ? '今日安排' : '当天安排'}</h2>${blocks.length ? '<span class="muted small">点任务可修改</span>' : (fixedItems.some((it) => it.ev.kind === 'course') ? '<span class="muted small">点课程可管理</span>' : '')}</div>
      ${list
        ? `<div class="timeline">${list}</div>`
        : emptyHTML(emptyTitle, emptySub, `<div class="btn-row" style="justify-content:center"><button class="btn primary" type="button" data-action="open-add">添加任务</button></div>`)}
    `;
  }

  /* ------------------------------ 渲染：安排 ------------------------------ */
  function renderPlan() {
    const el = $('#view-plan');
    if (!el) return;
    const now = Date.now();
    const today0 = startOfDay(now);
    const horizon = state.settings.horizonDays || 14;
    const end = today0 + horizon * DAY;
    const future = state.blocks.filter((b) => b.end > now && b.start < end).sort((a, b) => a.start - b.start);
    const groups = new Map();
    for (const b of future) {
      const key = startOfDay(Math.max(b.start, now));
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b);
    }
    const fixedByDay = new Map();
    for (let d = today0; d < end; d += DAY) {
      const items = fixedItemsForDay(d).filter((it) => it.end > now && it.start < end);
      if (items.length) fixedByDay.set(d, items);
    }
    const keys = Array.from(new Set(Array.from(groups.keys()).concat(Array.from(fixedByDay.keys())))).sort((a, b) => a - b);
    let totalMin = 0;
    for (const b of future) totalMin += (b.end - b.start) / MIN;
    const daysHTML = keys.map((k) => {
      const bs = groups.get(k) || [];
      const gs = fixedByDay.get(k) || [];
      const sum = bs.reduce((s, b) => s + (b.end - b.start) / MIN, 0);
      const d = new Date(k);
      const rel = relativeLabel(k);
      const wk = weekLabel(k);
      const entries = bs.map((b) => ({ start: b.start, html: blockHTML(b) }))
        .concat(gs.map((it) => ({ start: it.start, html: fixedBlockHTML(it) })))
        .sort((a, b) => a.start - b.start);
      return `<section class="day-group">
        <div class="day-head">
          <div class="day-badge"><span>${d.getMonth() + 1}月</span><b>${d.getDate()}</b></div>
          <div class="day-head-text"><b>${rel}</b><span>${wk} · ${fmtMD(k)}${sum ? ' · ' + fmtDur(Math.round(sum)) : ''}</span></div>
          <span class="muted small">${bs.length ? bs.length + ' 项' : ''}</span>
        </div>
        <div class="timeline">${entries.map((e) => e.html).join('')}</div>
      </section>`;
    }).join('');
    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1>未来安排</h1>
          <p>未来 ${horizon} 天${future.length ? ' · 待办共 ' + fmtDur(Math.round(totalMin)) + ' · ' + future.length + ' 个时段' : ''}${fixedByDay.size ? ' · 含课程/固定日程' : ''}</p>
        </div>
      </div>
      ${conflictsHTML()}
      ${keys.length
        ? daysHTML
        : emptyHTML('未来 ' + horizon + ' 天还没有安排', '添加任务后，会自动排进合适的空闲时段。', `<div class="btn-row" style="justify-content:center"><button class="btn primary" type="button" data-action="open-add">添加任务</button></div>`)}
    `;
  }

  /* ------------------------------ 渲染：任务 ------------------------------ */
  function taskListSort(a, b) {
    const ac = conflicts[a.id] ? 0 : 1, bc = conflicts[b.id] ? 0 : 1;
    if (ac !== bc) return ac - bc;
    const ad = a.deadline != null ? a.deadline : Infinity;
    const bd = b.deadline != null ? b.deadline : Infinity;
    if (ad !== bd) return ad - bd;
    if (a.priority !== b.priority) return b.priority - a.priority;
    return (a.createdAt || 0) - (b.createdAt || 0);
  }
  function taskCardHTML(t) {
    const c = conflicts[t.id];
    const rem = remainingOf(t);
    const tags = [];
    tags.push(`<span class="tag">${fmtDur(rem)}${t.doneMinutes > 0 ? ' / 共 ' + fmtDur(t.minutes) : ''}</span>`);
    if (t.deadline != null) tags.push(`<span class="tag">${t.deadline < Date.now() ? '已逾期 ' : '截止 '}${esc(fmtDeadline(t.deadline))}</span>`);
    tags.push(`<span class="tag${t.priority === 3 ? ' tag-warn' : ''}">${PRIORITY_LABEL[t.priority] || '中优先'}</span>`);
    if (t.fixedStart != null) tags.push(`<span class="tag">固定 ${esc(fmtMD(t.fixedStart) + ' ' + fmtTime(t.fixedStart))}</span>`);
    if (!t.splittable) tags.push('<span class="tag">不拆分</span>');
    if (t.earliest != null) tags.push(`<span class="tag">最早 ${esc(fmtMD(t.earliest) + ' ' + fmtTime(t.earliest))}</span>`);
    return `<div class="task-card prio-${t.priority}${c ? ' has-conflict' : ''}">
      <button class="task-check" type="button" data-action="complete-task" data-task="${esc(t.id)}" title="完成整个任务" aria-label="完成整个任务"></button>
      <div class="task-main" data-action="edit-task" data-task="${esc(t.id)}">
        <div class="task-title">${esc(t.title)}${c ? ' <span class="badge warn">需调整</span>' : ''}</div>
        <div class="tag-row">${tags.join('')}</div>
        ${c ? `<div class="task-conflict">${esc(c.reason || '暂时排不下')}${c.shortfallMin ? '，还差 ' + fmtDur(c.shortfallMin) : ''}</div>` : ''}
        ${t.notes ? `<div class="task-notes">${esc(t.notes)}</div>` : ''}
      </div>
    </div>`;
  }
  function doneCardHTML(t) {
    const doneTag = t.completedAt ? `<span class="tag">${fmtTime(t.completedAt)} 完成</span>` : '';
    return `<div class="task-card done prio-${t.priority}">
      <div class="task-check static" aria-hidden="true">${ICON.check}</div>
      <div class="task-main" data-action="edit-task" data-task="${esc(t.id)}">
        <div class="task-title">${esc(t.title)}</div>
        <div class="tag-row"><span class="tag">${fmtDur(t.minutes)}</span>${doneTag}</div>
      </div>
      <button class="btn tiny" type="button" data-action="restore-task" data-task="${esc(t.id)}">恢复</button>
    </div>`;
  }
  function taskMatchesQuery(t, q) {
    if (!q) return true;
    return (String(t.title || '') + '\n' + String(t.notes || '')).toLowerCase().includes(q);
  }
  function renderTaskList() {
    const box = $('#taskList');
    if (!box) return;
    const q = taskQuery.trim().toLowerCase();
    const open = state.tasks.filter((t) => t.status !== 'done').sort(taskListSort);
    const done = state.tasks.filter((t) => t.status === 'done')
      .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));

    if (taskMode === 'done') {
      const filtered = q ? done.filter((t) => taskMatchesQuery(t, q)) : done;
      if (!filtered.length) {
        box.innerHTML = emptyHTML(
          q ? '没有匹配的已完成任务' : '还没有已完成任务',
          q ? '换个关键词试试。' : (open.length ? '完成任务后会出现在这里。' : ''),
          q ? '' : (open.length ? '<div class="btn-row" style="justify-content:center"><button class="btn" type="button" data-action="task-mode" data-mode="open">返回待办</button></div>' : '')
        );
        return;
      }
      const slice = filtered.slice(0, doneLimit);
      const groups = [];
      const byDay = new Map();
      for (const t of slice) {
        const ts = t.completedAt || t.deadline || t.createdAt || Date.now();
        const key = startOfDay(ts);
        if (!byDay.has(key)) { byDay.set(key, []); groups.push(key); }
        byDay.get(key).push(t);
      }
      let html = q ? `<div class="list-meta">找到 ${filtered.length} 条</div>` : '';
      for (const key of groups) {
        html += `<div class="done-day"><span>${esc(relativeLabel(key))}</span><span class="done-day-date">${esc(fmtMD(key))}</span><span class="done-day-count">${byDay.get(key).length} 项</span></div>`;
        html += byDay.get(key).map(doneCardHTML).join('');
      }
      if (slice.length < filtered.length) {
        html += `<button class="btn soft load-more" type="button" data-action="more-done">显示更多（还有 ${filtered.length - slice.length} 个）</button>`;
      }
      box.innerHTML = html;
      return;
    }

    const filtered = q ? open.filter((t) => taskMatchesQuery(t, q)) : open;
    if (!filtered.length) {
      box.innerHTML = emptyHTML(
        q ? '没有匹配的待办' : '没有待办任务',
        q ? '换个关键词试试。' : (done.length ? '可以在“已完成”里查看历史。' : '在输入框里添加一个任务开始吧。'),
        q ? '' : (done.length ? '<div class="btn-row" style="justify-content:center"><button class="btn" type="button" data-action="task-mode" data-mode="done">查看已完成</button></div>' : '')
      );
      return;
    }
    box.innerHTML = `<div class="section-head"><h2>待办</h2><span class="muted small">${q ? '找到 ' + filtered.length + ' 个' : filtered.length + ' 个'}</span></div>`
      + filtered.map(taskCardHTML).join('');
  }
  function renderTasks() {
    const el = $('#view-tasks');
    if (!el) return;
    const open = state.tasks.filter((t) => t.status !== 'done').sort(taskListSort);
    const done = state.tasks.filter((t) => t.status === 'done').sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));
    const aiOn = aiReady();
    if (taskMode === 'done' && !done.length) taskMode = 'open';
    const total = open.length + done.length;
    const quick = `<section class="card quick-card">
        <form id="quickForm" class="quick-form">
          <input id="quickInput" type="text" placeholder="写周报 2小时 周五18点前" autocomplete="off" enterkeyhint="send" aria-label="一句话添加任务">
          <button id="quickBtn" class="btn primary" type="submit">添加</button>
        </form>
        <div class="hint">一句话添加：可写时长、截止时间、“重要/不急”。${aiOn ? ' <span class="badge ok">AI 解析已开启</span>' : ' <button class="linklike" type="button" data-action="goto-ai">开启 AI 解析</button>'} · <button class="linklike" type="button" data-action="open-add">详细填写</button></div>
        <div class="quick-preview" id="quickPreview" aria-live="polite"></div>
      </section>`;
    const tabs = done.length ? `<div class="task-tabs" role="group" aria-label="任务状态">
        <button class="task-tab${taskMode === 'open' ? ' active' : ''}" type="button" aria-pressed="${taskMode === 'open'}" data-action="task-mode" data-mode="open">待办 <span class="count">${open.length}</span></button>
        <button class="task-tab${taskMode === 'done' ? ' active' : ''}" type="button" aria-pressed="${taskMode === 'done'}" data-action="task-mode" data-mode="done">已完成 <span class="count">${done.length}</span></button>
      </div>` : '';
    const search = total ? `<div class="task-search">${ICON.search}<input id="taskSearch" type="search" value="${esc(taskQuery)}" placeholder="搜索标题或备注" aria-label="搜索任务" autocomplete="off"></div>` : '';
    const head = `<div class="page-head">
        <div>
          <h1>任务</h1>
          <p>${open.length} 个待办${done.length ? ' · ' + done.length + ' 个已完成' : ''}</p>
        </div>
      </div>`;
    if (!total) {
      el.innerHTML = head + quick + emptyHTML('还没有待办任务', '在上面输入一句话，或者点击右下角的＋详细填写。', '');
      updateQuickPreview();
      return;
    }
    el.innerHTML = `
      ${head}
      ${taskMode === 'open' ? quick : ''}
      ${tabs}
      ${search}
      <div id="taskList"></div>
    `;
    if (taskMode === 'open') updateQuickPreview();
    renderTaskList();
  }

  /* ------------------------------ 渲染：设置 ------------------------------ */
  function renderSettings() {
    const el = $('#view-settings');
    if (!el) return;
    const s = state.settings;
    const aiOn = aiReady();
    const aiBadge = aiOn ? '<span class="badge ok">已开启</span>' : (aiCfg.enabled ? '<span class="badge warn">缺 Key</span>' : '<span class="badge">未开启</span>');
    const courses = courseItems();
    const fixedList = state.fixed.filter((f) => f.kind !== 'course').map((f) => {
      const days = f.days.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => '周' + '日一二三四五六'[d]).join('、');
      return `<div class="fixed-item">
        <div><b>${esc(f.title)}</b><div class="muted">${esc(days)} · ${esc(f.start)}–${esc(f.end)}</div></div>
        <button class="icon-btn" type="button" data-action="delete-fixed" data-id="${esc(f.id)}" aria-label="删除固定日程">✕</button>
      </div>`;
    }).join('');
    const dayChips = [1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="chip-check"><input type="checkbox" name="fdays" value="${d}"><span>周${'日一二三四五六'[d]}</span></label>`).join('');
    const bridge = nativeBridge();
    let launcherIconName = '';
    if (bridge && typeof bridge.getLauncherIcon === 'function') {
      try { launcherIconName = bridge.getLauncherIcon() === 'WHALE' ? '小鲸日历' : '阿啵'; } catch (err) { launcherIconName = '阿啵'; }
    }
    const notifSupported = !!bridge || typeof Notification !== 'undefined';
    let perm = 'unsupported';
    if (bridge && typeof bridge.getNotificationStatus === 'function') {
      try { perm = bridge.getNotificationStatus(); } catch (err) { perm = 'default'; }
    } else if (notifSupported) {
      perm = Notification.permission;
    }
    const notifText = perm === 'granted'
      ? (bridge ? '已允许：到点由系统通知提醒（App 关闭后也有效）。' : '已允许（App 打开时生效）。')
      : perm === 'denied'
        ? (bridge ? '通知未开启：点下面按钮，或到系统设置里允许本应用通知。' : '已被拒绝，可在浏览器设置里重新开启。')
        : perm === 'unsupported'
          ? '此浏览器不支持通知。'
          : (bridge ? '尚未开启：点击下面按钮允许通知，之后 App 关闭后也会提醒。' : '尚未开启。关闭 App 后的可靠提醒请用“导出 .ics 到日历”。');
    el.innerHTML = `
      <div class="page-head">
        <div>
          <h1>设置</h1>
          <p>外观、排程规则、AI 与数据</p>
        </div>
      </div>
      <nav class="settings-nav" aria-label="设置分区">
        <button class="chip" type="button" data-action="jump-settings" data-target="appearanceCard">外观</button>
        <button class="chip" type="button" data-action="jump-settings" data-target="courseCard" aria-label="课程表设置">课程</button>
        <button class="chip" type="button" data-action="jump-settings" data-target="rulesCard" aria-label="排程规则设置">规则</button>
        <button class="chip" type="button" data-action="jump-settings" data-target="fixedCard" aria-label="固定日程设置">固定</button>
        <button class="chip" type="button" data-action="jump-settings" data-target="aiCard">AI 解析</button>
        <button class="chip" type="button" data-action="jump-settings" data-target="dataCard" aria-label="提醒与数据设置">数据</button>
      </nav>
      <section class="card" id="appearanceCard">
        <h2>外观</h2>
        <div class="field-label">主题色</div>
        <div class="theme-grid">
          ${THEMES.map((t) => `<button type="button" class="theme-swatch${prefs.theme === t.id ? ' active' : ''}" data-action="set-theme" data-theme="${t.id}" aria-label="主题色：${t.name}" aria-pressed="${prefs.theme === t.id}">
            <span class="swatch" style="--sw:${t.swatch}"></span>
            <span>${t.name}</span>
          </button>`).join('')}
        </div>
        <div class="field-label" style="margin-top:16px">深浅模式</div>
        <div class="seg">
          <label><input type="radio" name="colorMode" value="auto" ${prefs.mode === 'auto' ? 'checked' : ''}><span>跟随系统</span></label>
          <label><input type="radio" name="colorMode" value="light" ${prefs.mode === 'light' ? 'checked' : ''}><span>浅色</span></label>
          <label><input type="radio" name="colorMode" value="dark" ${prefs.mode === 'dark' ? 'checked' : ''}><span>深色</span></label>
        </div>
        <div class="hint">主题色和深浅模式只保存在本机浏览器，可随时切换，不影响任务数据。</div>
        ${bridge && typeof bridge.pickLauncherIcon === 'function' ? `
          <div class="field-label" style="margin-top:16px">桌面图标</div>
          <div class="launcher-row">
            <span class="muted small">当前：${esc(launcherIconName)} · 可切换阿啵 / 小鲸日历</span>
            <button class="btn tiny" type="button" data-action="pick-launcher-icon">更换图标</button>
          </div>` : ''}
      </section>

      <section class="card" id="courseCard">
        <h2>课程表 <span class="badge${courses.length ? ' ok' : ''}">${courses.length ? courses.length + ' 节' : '未导入'}</span></h2>
        <div class="hint" style="margin-top:0">导入课程表后，上课时间会自动避开；支持粘贴文字 / Excel 内容，以及 .txt、.csv、.ics 和图片识别（图片需要已配置支持视觉的 AI 模型）。</div>
        <div class="btn-row" style="margin-top:10px">
          <button class="btn primary" type="button" data-action="open-courses">${courses.length ? '管理 / 导入课程表' : '导入课程表'}</button>
        </div>
      </section>

      <section class="card" id="rulesCard">
        <h2>排程规则</h2>
        <form id="settingsForm" class="form">
          <div class="row2">
            <label>每天开始<input type="time" id="sDayStart" value="${esc(s.dayStart)}"></label>
            <label>每天结束<input type="time" id="sDayEnd" value="${esc(s.dayEnd)}"></label>
          </div>
          <div class="row2">
            <label>规划天数<input type="number" id="sHorizon" min="1" max="60" inputmode="numeric" value="${s.horizonDays}"></label>
            <label>任务间隔（分钟）<input type="number" id="sBreak" min="0" max="180" step="5" inputmode="numeric" value="${s.breakMin}"></label>
          </div>
          <div class="row2">
            <label>最短时段（分钟）<input type="number" id="sMinChunk" min="5" max="240" step="5" inputmode="numeric" value="${s.minChunkMin}"></label>
            <label class="checkline" style="align-self:end;padding-bottom:10px"><input type="checkbox" id="sWeekends" ${s.includeWeekends ? 'checked' : ''}><span>包含周末</span></label>
          </div>
          <div class="hint">“每天结束”早于开始时间时视为跨夜（如 22:00–02:00）。截止任务必须赶在截止时间前完成。</div>
          <button class="btn primary" type="submit">保存规则并重新排程</button>
        </form>
      </section>

      <section class="card" id="fixedCard">
        <h2>固定日程</h2>
        <div class="hint" style="margin-top:0">每周重复的固定安排（上班、健身等），排任务时会避开；课程请用上面的“课程表”导入。</div>
        ${fixedList || '<div class="muted" style="margin:8px 0">还没有固定日程</div>'}
        <form id="fixedForm" class="form" style="margin-top:12px">
          <label>名称<input type="text" id="fTitle" placeholder="例如：上班" required maxlength="60"></label>
          <div class="chips form-chips">${dayChips}</div>
          <div class="row2">
            <label>开始<input type="time" id="fStart" value="09:00" required></label>
            <label>结束<input type="time" id="fEnd" value="18:00" required></label>
          </div>
          <button class="btn" type="submit">添加固定日程</button>
        </form>
      </section>

      <section class="card" id="aiCard">
        <h2>AI 解析 ${aiBadge}</h2>
        <form id="aiForm" class="form">
          <label class="checkline"><input type="checkbox" id="aiEnabled" ${aiCfg.enabled ? 'checked' : ''}><span>用 AI 解析一句话任务</span></label>
          <div class="field-label">服务预设</div>
          <div class="chips form-chips">
            <button class="chip" type="button" data-action="fill-ai-provider" data-url="https://api.deepseek.com" data-model="deepseek-chat" data-provider-name="DeepSeek">DeepSeek</button>
            <button class="chip" type="button" data-action="fill-ai-provider" data-url="https://opencode.ai/inference/openai/v1" data-model="glm-5.3" data-provider-name="OpenCode Console">OpenCode Console</button>
            <button class="chip" type="button" data-action="fill-ai-provider" data-url="https://opencode.ai/inference/go/openai/v1" data-model="glm-5.3" data-provider-name="OpenCode Go">OpenCode Go</button>
          </div>
          <label>接口地址（OpenAI 兼容）<input type="url" id="aiBase" value="${esc(aiCfg.baseUrl)}" placeholder="https://api.deepseek.com" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <label>模型<input type="text" id="aiModel" value="${esc(aiCfg.model)}" placeholder="deepseek-chat / glm-5.3" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <label>API Key<input type="password" id="aiKey" value="${esc(aiCfg.key)}" placeholder="sk-..." autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <div class="hint">Key 只保存在本机，不会写进备份。AI 只把一句话转成任务字段，排程仍在本机完成；断网或没填 Key 时自动使用本地解析。OpenCode 可用上面的 Console / Go 预设：Go 自动带会话请求头；免费模型仅限 OpenCode 客户端，第三方接口会返回 403。Android 版通过原生请求访问 AI 接口，网页版可能受浏览器 CORS 限制。</div>
          <div class="btn-row">
            <button class="btn primary" type="submit">保存 AI 设置</button>
            <button class="btn" type="button" data-action="test-ai">测试连接</button>
          </div>
        </form>
      </section>

      <section class="card" id="dataCard">
        <h2>提醒与数据</h2>
        <div class="hint" style="margin-top:0">开始提醒：${esc(notifText)}</div>
        <div class="btn-row" style="margin-top:10px">
          ${perm !== 'granted' && notifSupported ? '<button class="btn" type="button" data-action="enable-notif">开启开始提醒</button>' : ''}
          <button class="btn" type="button" data-action="export-json">导出备份</button>
          <button class="btn" type="button" data-action="import-json">导入备份</button>
          <button class="btn" type="button" data-action="export-ics">导出 .ics 到日历</button>
        </div>
        <input type="file" id="importFile" accept="application/json,.json" hidden>
        <div class="hint" style="margin-top:10px">点“导出 .ics”后选择系统日历打开文件即可导入，这是 App 关闭后也能可靠提醒的方式。导出文件在“下载”目录里。</div>
      </section>

      <section class="card">
        <h2>使用提示</h2>
        <ul class="tips">
          <li>任务会按截止时间和优先级自动放入空闲时段；可拆分的任务会拆成多段。</li>
          <li>新增或修改任务后，已排好的安排在仍然合适时不会移动；正在进行的时段和固定任务不动。</li>
          <li>排不下的任务会显示“需调整”和原因，缩短时长或放宽截止时间后自动重排。</li>
          ${bridge ? '<li>这是离线 Android 应用：开头的提醒由系统本地通知触发；导出的备份和 .ics 保存在“下载”目录。</li>' : '<li>在 Chrome 菜单里选“安装应用 / 添加到主屏幕”，之后可以像 App 一样离线使用。</li>'}
        </ul>
      </section>
      <section class="card about-card">
        <div class="about-head">
          <img src="icon-192.png" alt="">
          <div>
            <b>今日有鱼</b>
            <span>v${APP_VERSION} · 本地优先的自动排程</span>
          </div>
        </div>
        <div class="about-links">
          <a href="https://github.com/xhxiaohan81-cloud/jinri-youyu" target="_blank" rel="noopener noreferrer">GitHub 源码与更新</a>
        </div>
      </section>
    `;
  }

  /* ------------------------------ 课程表 ------------------------------ */
  const COURSE_AI_PROMPT = [
    '你是课程表解析助手。把用户提供的课程表内容解析成 JSON。只输出 JSON，不要 Markdown 或解释。',
    '输出格式：{"courses":[{"name":"课程名","day":1,"startPeriod":1,"endPeriod":2,"start":null,"end":null,"weeks":[1,2,3],"room":"","teacher":""}]}',
    '规则：day 用 1=周一、2=周二、…、7=周日；startPeriod/endPeriod 是第几节课（1-12），不知道或原文给的是具体时间就填 null；start/end 是 HH:MM（24 小时制），只有原文给出具体时间才填，否则填 null；weeks 是周次整数数组，1-16 周就是 1 到 16 的数组，单周为奇数周、双周为偶数周，没有提到周次就填 null；room、teacher 没有就留空。不要编造课程，看不清的可以跳过。只输出 JSON。'
  ].join('\n');

  function courseRowHTML(ev) {
    const parts = [];
    if (ev.periodStart && ev.periodEnd) {
      parts.push(ev.periodStart === ev.periodEnd ? '第' + ev.periodStart + '节' : ev.periodStart + '-' + ev.periodEnd + '节');
    }
    parts.push(ev.start + '–' + ev.end);
    if (ev.weeks && ev.weeks.length) parts.push(S.formatWeeks(ev.weeks));
    if (ev.room) parts.push(ev.room);
    if (ev.teacher) parts.push(ev.teacher);
    return `<div class="course-row">
      <div class="course-text"><b>${esc(ev.title)}</b><span>${esc(parts.join(' · '))}</span></div>
      <button class="icon-btn" type="button" data-action="delete-course" data-id="${esc(ev.id)}" aria-label="删除课程">✕</button>
    </div>`;
  }

  function courseSheetHTML() {
    const aiOn = aiReady();
    const courses = courseItems().slice().sort((a, b) => {
      const da = (a.days[0] + 6) % 7, db = (b.days[0] + 6) % 7;
      if (da !== db) return da - db;
      return timeToMs(a.start) - timeToMs(b.start);
    });
    const dayOrder = [1, 2, 3, 4, 5, 6, 0];
    const grouped = dayOrder.map((d) => {
      const list = courses.filter((c) => c.days.includes(d)).sort((a, b) => timeToMs(a.start) - timeToMs(b.start));
      if (!list.length) return '';
      return `<div class="course-day"><div class="course-day-title">周${'一二三四五六日'[(d + 6) % 7]}</div>${list.map(courseRowHTML).join('')}</div>`;
    }).join('');
    const termDefault = state.settings.lastTermStart ? toDateInput(state.settings.lastTermStart) : '';
    const nPeriods = state.settings.periodTimes.length;
    const periodOptions = (sel) => Array.from({ length: nPeriods }, (_, i) => `<option value="${i + 1}"${sel === i + 1 ? ' selected' : ''}>第${i + 1}节</option>`).join('');
    const periodRows = state.settings.periodTimes.map((p, i) =>
      `<div class="period-row"><span>第${i + 1}节</span><input type="time" data-period-start="${i}" value="${esc(p.start)}" aria-label="第${i + 1}节开始"><input type="time" data-period-end="${i}" value="${esc(p.end)}" aria-label="第${i + 1}节结束"></div>`
    ).join('');
    return `
      <div class="sheet-grab" aria-hidden="true"><span></span></div>
      <div class="sheet-head">
        <h2 id="sheetTitle">课程表</h2>
        <button class="icon-btn" type="button" data-close aria-label="关闭">✕</button>
      </div>
      <div class="course-toolbar">
        <span class="muted small">已导入 ${courses.length} 节课程</span>
        ${courses.length ? '<button class="linklike" type="button" data-action="clear-courses">清空课程</button>' : ''}
      </div>
      <div class="form" style="margin-bottom:12px">
        <label>第 1 周的周一（带周次的课程需要）<input type="date" id="courseTerm" value="${esc(termDefault)}"></label>
        <div class="hint" id="courseTermHint" style="margin-top:-4px"></div>
      </div>
      <details class="sheet-section" open>
        <summary>导入课程表</summary>
        <div class="hint" style="margin-top:0">每行一节课，例如：<br><b>高等数学 周一 1-2节 1-16周 教A101 张老师</b><br>可从 Excel 直接复制粘贴；也支持 AI 解析、图片识别和文件导入。</div>
        <textarea id="courseText" rows="4" placeholder="高等数学 周一 1-2节 1-16周 教A101 张老师&#10;大学英语 周三 3-4节 1-16周(双) 外语楼203"></textarea>
        <div class="btn-row">
          <button class="btn primary" type="button" data-action="import-course-text">解析并导入</button>
          ${aiOn ? '<button class="btn" type="button" data-action="import-course-ai">AI 解析文字</button>' : ''}
          <button class="btn" type="button" data-action="choose-course-file">选择文件</button>
          <input type="file" id="courseFile" accept=".txt,.csv,.ics,text/plain,text/csv,text/calendar,image/*" hidden>
        </div>
        <div class="hint">文件支持 .txt / .csv（按文字解析）、.ics（每周重复的课程事件）和图片（需要已配置支持图片的 AI 模型）。</div>
      </details>
      <details class="sheet-section">
        <summary>手动添加一节课</summary>
        <form id="courseManualForm" class="form">
          <label>课程名<input id="cName" type="text" maxlength="60" required placeholder="例如：高等数学"></label>
          <div class="row2">
            <label>星期<select id="cDay">${dayOrder.map((d) => `<option value="${d}">周${'一二三四五六日'[(d + 6) % 7]}</option>`).join('')}</select></label>
            <label>周次（留空 = 每周）<input id="cWeeks" type="text" placeholder="如 1-16 或 1-16(单)"></label>
          </div>
          <div class="row2">
            <label>开始节次<select id="cStartP">${periodOptions(1)}</select></label>
            <label>结束节次<select id="cEndP">${periodOptions(2)}</select></label>
          </div>
          <div class="row2">
            <label>地点<input id="cRoom" type="text" maxlength="40"></label>
            <label>老师<input id="cTeacher" type="text" maxlength="40"></label>
          </div>
          <button class="btn" type="submit">添加课程</button>
        </form>
      </details>
      ${grouped ? `<div class="section-head"><h2>课程</h2><span class="muted small">${courses.length} 节</span></div><div class="course-list">${grouped}</div>` : '<div class="empty small-empty">还没有课程，先在上面导入或手动添加。</div>'}
      <details class="sheet-section">
        <summary>节次时间设置</summary>
        <div class="hint" style="margin-top:0">默认时间仅供参考，请按学校作息核对。修改后会同步更新按节次添加的课程。</div>
        <form id="periodForm" class="form">
          <div class="period-grid">${periodRows}</div>
          <button class="btn" type="submit">保存节次时间</button>
        </form>
      </details>
    `;
  }

  function termStartFromInput(v) {
    if (!v) return null;
    const p = String(v).split('-').map(Number);
    if (p.length !== 3 || !p.every(Number.isFinite)) return null;
    const ts = new Date(p[0], p[1] - 1, p[2]).getTime();
    return startOfDay(ts) - ((new Date(ts).getDay() + 6) % 7) * DAY;
  }
  function updateCourseTermHint() {
    const hint = $('#courseTermHint');
    if (!hint) return;
    const input = $('#courseTerm');
    if (!input || !input.value) {
      hint.textContent = '不填的话，带周次的课程会按“每周”占用；建议填写后再导入。';
      return;
    }
    const term = termStartFromInput(input.value);
    if (term == null) { hint.textContent = '日期格式不正确'; return; }
    const wk = Math.floor((startOfDay(Date.now()) - term) / (7 * DAY)) + 1;
    const status = wk < 1 ? '还没到第 1 周' : '当前是第 ' + wk + ' 周';
    hint.textContent = '第 1 周按 ' + toDateInput(term) + '（周一）计算；' + status + '。带周次的课程只在对应周生效。';
  }
  function openCourseSheet() {
    courseSheetOpen = true;
    editingId = null;
    $('#sheet').innerHTML = courseSheetHTML();
    $('#overlay').hidden = false;
    document.body.classList.add('no-scroll');
    updateCourseTermHint();
    afterSheetOpen();
  }
  function refreshCourseSheet() {
    if (!courseSheetOpen) return;
    const overlay = $('#overlay');
    if (!overlay || overlay.hidden) return;
    const sheet = $('#sheet');
    const scrollTop = sheet.scrollTop;
    sheet.innerHTML = courseSheetHTML();
    sheet.scrollTop = scrollTop;
    updateCourseTermHint();
  }

  function normalizeCourseCandidate(c, termStart) {
    if (!c || !c.name) return null;
    const day = Number(c.day);
    if (!Number.isInteger(day) || day < 0 || day > 6) return null;
    let start = c.start, end = c.end;
    let sp = c.periodStart != null ? Number(c.periodStart) : null;
    let ep = c.periodEnd != null ? Number(c.periodEnd) : null;
    if (!Number.isInteger(sp) || sp < 1 || sp > state.settings.periodTimes.length) sp = null;
    if (!Number.isInteger(ep) || ep < 1 || ep > state.settings.periodTimes.length) ep = null;
    if (sp && !ep) ep = sp;
    if (ep && !sp) sp = ep;
    if (timeStrOk(start) && timeStrOk(end)) {
      start = padTime(start); end = padTime(end);
    } else if (sp != null && ep != null && sp <= ep) {
      const a = state.settings.periodTimes[sp - 1], b = state.settings.periodTimes[ep - 1];
      start = a.start; end = b.end;
    } else {
      return null;
    }
    let weeks = null;
    if (Array.isArray(c.weeks)) {
      const arr = Array.from(new Set(c.weeks.map(Number).filter((w) => Number.isInteger(w) && w >= 1 && w <= 60))).sort((a, b) => a - b);
      if (arr.length) weeks = arr;
    } else if (typeof c.weeks === 'string' && c.weeks.trim()) {
      const res = S.parseWeeksText(c.weeks);
      if (res.weeks && res.weeks.length) weeks = res.weeks;
    }
    const ownTerm = c.termStart != null ? Number(c.termStart) : null;
    const cTerm = weeks ? (ownTerm != null ? ownTerm : termStart) : null;
    return {
      name: String(c.name).trim().slice(0, 120), day, start, end,
      periodStart: sp, periodEnd: ep, weeks,
      termStart: weeks ? cTerm : null,
      room: String(c.room || '').trim().slice(0, 100),
      teacher: String(c.teacher || '').trim().slice(0, 100)
    };
  }
  function isDuplicateCourse(ev) {
    return state.fixed.some((f) => f.kind === 'course' && f.title === ev.title &&
      Array.isArray(f.days) && f.days.includes(ev.days[0]) &&
      f.start === ev.start && f.end === ev.end &&
      (f.periodStart || null) === (ev.periodStart || null) &&
      (f.periodEnd || null) === (ev.periodEnd || null) &&
      String(f.weeks || '') === String(ev.weeks || '') &&
      (f.termStart || 0) === (ev.termStart || 0) &&
      (f.room || '') === (ev.room || '') &&
      (f.teacher || '') === (ev.teacher || ''));
  }
  function addCourseObjects(list, termStart, source) {
    const normalized = (list || []).map((c) => normalizeCourseCandidate(c, termStart)).filter(Boolean);
    if (!normalized.length) { toast('没有识别到有效课程'); return 0; }
    if (normalized.some((c) => c.weeks && !c.termStart)) { toast('课程带有周次，请先填写第 1 周的周一'); return 0; }
    const toAdd = [];
    for (const c of normalized) {
      const ev = {
        id: uid('f'), title: c.name, days: [c.day], start: c.start, end: c.end, kind: 'course',
        periodStart: c.periodStart, periodEnd: c.periodEnd, weeks: c.weeks,
        termStart: c.termStart, room: c.room, teacher: c.teacher
      };
      if (!isDuplicateCourse(ev)) toAdd.push(ev);
    }
    if (!toAdd.length) { toast('这些课程已经导入过了'); return 0; }
    pushUndo();
    state.fixed.push(...toAdd);
    if (termStart) state.settings.lastTermStart = termStart;
    runPlan(); saveState(); render(); refreshCourseSheet();
    toast((source ? source + '：' : '') + '已导入 ' + toAdd.length + ' 节课程');
    return toAdd.length;
  }
  function importCourseTextLocal() {
    const el = $('#courseText');
    const text = el ? el.value.trim() : '';
    if (!text) { toast('先粘贴课程表文字'); return; }
    const result = S.parseCourseText(text, state.settings.periodTimes);
    if (!result.courses.length) { toast('没有识别到课程，格式例如：高等数学 周一 1-2节 1-16周 教A101 张老师'); return; }
    const term = termStartFromInput($('#courseTerm') ? $('#courseTerm').value : '');
    const suffix = result.errors.length ? '，跳过 ' + result.errors.length + ' 行' : '';
    const added = addCourseObjects(result.courses, term, '本地解析' + suffix);
    if (added && el) el.value = '';
  }
  function addManualCourse() {
    const name = ($('#cName').value || '').trim();
    if (!name) { toast('请填写课程名'); return; }
    const day = Number($('#cDay').value);
    if (!Number.isInteger(day) || day < 0 || day > 6) { toast('请选择星期'); return; }
    const startP = Number($('#cStartP').value), endP = Number($('#cEndP').value);
    const n = state.settings.periodTimes.length;
    if (!Number.isInteger(startP) || !Number.isInteger(endP) || startP < 1 || endP < startP || endP > n) { toast('节次范围不正确'); return; }
    const weeksText = ($('#cWeeks').value || '').trim();
    let weeks = null;
    if (weeksText) {
      const res = S.parseWeeksText(weeksText);
      if (!res.matched) { toast('周次格式看不懂，试试“1-16”或“1-16(单)”'); return; }
      weeks = res.weeks && res.weeks.length ? res.weeks : null;
    }
    const term = termStartFromInput($('#courseTerm') ? $('#courseTerm').value : '');
    if (weeks && !term) { toast('填了周次，请先填写第 1 周的周一'); return; }
    const sp = state.settings.periodTimes[startP - 1], ep = state.settings.periodTimes[endP - 1];
    addCourseObjects([{
      name, day, start: sp.start, end: ep.end, periodStart: startP, periodEnd: endP,
      weeks, room: ($('#cRoom').value || '').trim(), teacher: ($('#cTeacher').value || '').trim()
    }], term, '手动添加');
  }
  function deleteCourse(id) {
    const ev = state.fixed.find((f) => f.id === id);
    if (!ev) return;
    if (!window.confirm('删除课程「' + ev.title + '」？')) return;
    pushUndo();
    state.fixed = state.fixed.filter((f) => f.id !== id);
    runPlan(); saveState(); render(); refreshCourseSheet();
    toast('已删除课程');
  }
  function clearCourses() {
    const courses = courseItems();
    if (!courses.length) return;
    if (!window.confirm('清空全部 ' + courses.length + ' 节课程？')) return;
    pushUndo();
    state.fixed = state.fixed.filter((f) => f.kind !== 'course');
    runPlan(); saveState(); render(); refreshCourseSheet();
    toast('已清空课程表');
  }
  function savePeriodTimes() {
    const starts = $$('#periodForm [data-period-start]');
    const ends = $$('#periodForm [data-period-end]');
    if (!starts.length || starts.length !== ends.length) return;
    const next = state.settings.periodTimes.map((p) => ({ start: p.start, end: p.end }));
    for (let i = 0; i < next.length; i++) {
      const a = starts[i].value, b = ends[i].value;
      if (!timeStrOk(a) || !timeStrOk(b) || timeToMs(b) <= timeToMs(a)) { toast('第 ' + (i + 1) + ' 节的时间不正确'); return; }
      next[i] = { start: padTime(a), end: padTime(b) };
    }
    pushUndo();
    state.settings.periodTimes = next;
    for (const f of state.fixed) {
      if (f.kind === 'course' && f.periodStart && f.periodEnd && f.periodStart <= next.length && f.periodEnd <= next.length) {
        f.start = next[f.periodStart - 1].start;
        f.end = next[f.periodEnd - 1].end;
      }
    }
    runPlan(); saveState(); render(); refreshCourseSheet();
    toast('节次时间已保存，课程时间已同步');
  }
  function parseAIDay(v) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      const n = Math.round(v);
      if (n >= 1 && n <= 7) return n === 7 ? 0 : n;
      return null;
    }
    if (typeof v === 'string') {
      const t = v.trim();
      if (/^[1-7]$/.test(t)) { const n = Number(t); return n === 7 ? 0 : n; }
      const m = /(?:周|星期|礼拜)?([一二三四五六日天])/.exec(t);
      if (m) return ({ '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 })[m[1]];
    }
    return null;
  }
  function normalizeAICourses(data) {
    if (!data || typeof data !== 'object') throw new Error('AI 返回格式不正确');
    const arr = Array.isArray(data.courses) ? data.courses : (Array.isArray(data) ? data : []);
    const out = [];
    for (const c of arr) {
      if (!c) continue;
      const name = c.name || c.course || c.title;
      if (!name) continue;
      const day = parseAIDay(c.day != null ? c.day : c.weekday);
      if (day == null) continue;
      let start = null, end = null;
      if (timeStrOk(c.start)) start = padTime(c.start);
      if (timeStrOk(c.end)) end = padTime(c.end);
      let sp = Number(c.startPeriod), ep = Number(c.endPeriod);
      if (!Number.isInteger(sp) || sp < 1 || sp > state.settings.periodTimes.length) sp = null;
      if (!Number.isInteger(ep) || ep < 1 || ep > state.settings.periodTimes.length) ep = null;
      if (sp && !ep) ep = sp;
      if (ep && !sp) sp = ep;
      if (start && end) { sp = null; ep = null; }
      else if (sp && ep && sp <= ep) { start = state.settings.periodTimes[sp - 1].start; end = state.settings.periodTimes[ep - 1].end; }
      if (!start || !end) continue;
      let weeks = null;
      if (Array.isArray(c.weeks)) {
        const arr2 = Array.from(new Set(c.weeks.map(Number).filter((w) => Number.isInteger(w) && w >= 1 && w <= 60))).sort((a, b) => a - b);
        if (arr2.length) weeks = arr2;
      } else if (typeof c.weeks === 'string') {
        const r = S.parseWeeksText(c.weeks);
        if (r.weeks && r.weeks.length) weeks = r.weeks;
      }
      out.push({
        name: String(name).trim(), day, start, end, periodStart: sp, periodEnd: ep, weeks,
        room: typeof c.room === 'string' ? c.room : '', teacher: typeof c.teacher === 'string' ? c.teacher : ''
      });
    }
    return out;
  }
  async function aiParseCoursesText(text) {
    if (!aiReady()) throw new Error('未配置 AI');
    const content = await aiComplete([
      { role: 'system', content: COURSE_AI_PROMPT },
      { role: 'user', content: '请解析下面的课程表：\n' + text }
    ], { temperature: 0, maxTokens: 1600 });
    return normalizeAICourses(extractJSON(content));
  }
  async function aiParseCoursesImage(dataUrl) {
    if (!aiReady()) throw new Error('未配置 AI');
    const content = await aiComplete([
      { role: 'system', content: COURSE_AI_PROMPT },
      { role: 'user', content: [
        { type: 'text', text: '请识别这张课程表图片中的所有课程，并按约定输出 JSON。' },
        { type: 'image_url', image_url: { url: dataUrl } }
      ] }
    ], { temperature: 0, maxTokens: 1800 });
    return normalizeAICourses(extractJSON(content));
  }
  async function importCourseAIText() {
    const el = $('#courseText');
    const text = el ? el.value.trim() : '';
    if (!text) { toast('先粘贴课程表文字'); return; }
    if (!aiReady()) { toast('请先在设置 → AI 解析里配置接口和 Key'); return; }
    const btn = $('[data-action="import-course-ai"]');
    if (btn) { btn.disabled = true; btn.textContent = 'AI 解析中…'; }
    try {
      const term = termStartFromInput($('#courseTerm') ? $('#courseTerm').value : '');
      const courses = await aiParseCoursesText(text);
      const added = addCourseObjects(courses, term, 'AI 解析');
      if (added && el) el.value = '';
      if (!added && btn) { btn.disabled = false; btn.textContent = 'AI 解析文字'; }
    } catch (err) {
      console.warn(err);
      toast('AI 解析失败：' + String(err && err.message ? err.message : err).slice(0, 100));
      if (btn) { btn.disabled = false; btn.textContent = 'AI 解析文字'; }
    }
  }
  async function importCourseImage(dataUrl) {
    if (!aiReady()) { toast('图片识别需要先在设置 → AI 解析里配置模型和 Key'); return; }
    try {
      const term = termStartFromInput($('#courseTerm') ? $('#courseTerm').value : '');
      const courses = await aiParseCoursesImage(dataUrl);
      addCourseObjects(courses, term, '图片识别');
    } catch (err) {
      console.warn(err);
      toast('图片识别失败：' + String(err && err.message ? err.message : err).slice(0, 110));
    }
  }
  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(new Error('读取图片失败'));
      fr.readAsDataURL(file);
    });
  }
  async function handleCourseFile(file) {
    if (!file) return;
    const name = String(file.name || '').toLowerCase();
    const type = String(file.type || '').toLowerCase();
    try {
      if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/.test(name)) {
        if (file.size > 8 * 1024 * 1024) { toast('图片太大（最多 8MB）'); return; }
        const dataUrl = await readFileAsDataURL(file);
        await importCourseImage(dataUrl);
      } else if (type === 'text/calendar' || /\.ics$/.test(name)) {
        const text = await file.text();
        const result = S.parseICSCourses(text);
        if (!result.courses.length) { toast('没有在 .ics 文件里找到可导入的课程'); return; }
        addCourseObjects(result.courses, null, '.ics 导入' + (result.errors.length ? '，跳过 ' + result.errors.length + ' 项' : ''));
      } else {
        const text = await file.text();
        const result = S.parseCourseText(text, state.settings.periodTimes);
        if (!result.courses.length) {
          if (aiReady()) {
            const ta = $('#courseText');
            if (ta) ta.value = text.slice(0, 20000);
            toast('本地没有识别到课程，文字已放入输入框，可点“AI 解析文字”');
          } else {
            toast('没有识别到课程，请检查文件内容或格式');
          }
          return;
        }
        const term = termStartFromInput($('#courseTerm') ? $('#courseTerm').value : '');
        addCourseObjects(result.courses, term, '文件导入' + (result.errors.length ? '，跳过 ' + result.errors.length + ' 项' : ''));
      }
    } catch (err) {
      console.warn(err);
      toast('文件处理失败：' + String(err && err.message ? err.message : '未知错误').slice(0, 100));
    }
  }

  /* ------------------------------ 任务表单 ------------------------------ */
  function openTaskSheet(taskId) {
    courseSheetOpen = false;
    const t = taskId ? taskById(taskId) : null;
    editingId = t ? t.id : null;
    const deadline = t && t.deadline != null ? t.deadline : null;
    const earliest = t && t.earliest != null ? t.earliest : null;
    const fixedStart = t && t.fixedStart != null ? t.fixedStart : null;
    const prio = t ? t.priority : 2;
    const sheet = $('#sheet');
    sheet.innerHTML = `
      <div class="sheet-grab" aria-hidden="true"><span></span></div>
      <div class="sheet-head">
        <h2 id="sheetTitle">${t ? '编辑任务' : '添加任务'}</h2>
        <button class="icon-btn" type="button" data-close aria-label="关闭">✕</button>
      </div>
      <form id="taskForm" class="form">
        <label>任务标题<input id="tTitle" type="text" maxlength="120" required value="${esc(t ? t.title : '')}" placeholder="要做什么"></label>
        <label>预计时长（分钟）<input id="tMinutes" type="number" inputmode="numeric" min="5" max="1440" step="5" required value="${t ? t.minutes : 60}"></label>
        <div class="chips" id="durChips">
          ${[15, 30, 60, 90, 120].map((m) => `<button type="button" class="chip${(t ? t.minutes : 60) === m ? ' active' : ''}" data-min="${m}">${fmtDur(m)}</button>`).join('')}
        </div>
        <div class="field-label">优先级</div>
        <div class="seg">
          <label><input type="radio" name="tPriority" value="1" ${prio === 1 ? 'checked' : ''}><span>低</span></label>
          <label><input type="radio" name="tPriority" value="2" ${prio === 2 ? 'checked' : ''}><span>中</span></label>
          <label><input type="radio" name="tPriority" value="3" ${prio === 3 ? 'checked' : ''}><span>高</span></label>
        </div>
        <div class="field-label">截止时间（日期可留空）</div>
        <div class="row2">
          <label>日期<input id="tDeadlineDate" type="date" value="${t ? toDateInput(deadline) : ''}"></label>
          <label>时间（留空 = 23:59）<input id="tDeadlineTime" type="time" value="${deadline != null ? toTimeInput(deadline) : ''}"></label>
        </div>
        <div class="chips form-chips" id="deadlineChips" aria-label="快速设置截止日期">
          <button type="button" class="chip" data-deadline="today">今天</button>
          <button type="button" class="chip" data-deadline="tomorrow">明天</button>
          <button type="button" class="chip" data-deadline="next-mon">下周一</button>
          <button type="button" class="chip chip-quiet" data-deadline="clear">清空</button>
        </div>
        <div class="field-label">最早开始（可选）</div>
        <div class="row2">
          <label>日期<input id="tEarliestDate" type="date" value="${earliest != null ? toDateInput(earliest) : ''}"></label>
          <label>时间（留空 = 00:00）<input id="tEarliestTime" type="time" value="${earliest != null ? toTimeInput(earliest) : ''}"></label>
        </div>
        <label class="checkline"><input type="checkbox" id="tSplittable" ${t ? (t.splittable ? 'checked' : '') : 'checked'}><span>允许拆成多个时段</span></label>
        <label class="checkline"><input type="checkbox" id="tFixed" ${fixedStart != null ? 'checked' : ''}><span>固定时间（不自动移动）</span></label>
        <div id="fixedFields" class="row2" ${fixedStart != null ? '' : 'hidden'}>
          <label>固定日期<input id="tFixedDate" type="date" value="${fixedStart != null ? toDateInput(fixedStart) : ''}"></label>
          <label>固定开始时间<input id="tFixedTime" type="time" value="${fixedStart != null ? toTimeInput(fixedStart) : ''}"></label>
        </div>
        <label>备注（可选）<textarea id="tNotes" rows="2" maxlength="1000">${esc(t ? t.notes : '')}</textarea></label>
        ${t ? `<div class="hint">已完成 ${fmtDur(t.doneMinutes || 0)} / 计划 ${fmtDur(t.minutes)}。${t.fixedStart != null ? '固定任务只能手动移动。' : ''}</div>` : ''}
        <div class="btn-row">
          <button class="btn primary" type="submit">${t ? '保存修改' : '添加并排程'}</button>
          ${t ? '<button class="btn danger" type="button" id="tDelete">删除</button>' : ''}
          <button class="btn" type="button" data-close>取消</button>
        </div>
      </form>
    `;
    $('#overlay').hidden = false;
    document.body.classList.add('no-scroll');
    afterSheetOpen('#tTitle');

    $$('#durChips .chip', sheet).forEach((chip) => {
      chip.addEventListener('click', () => {
        $('#tMinutes').value = chip.dataset.min;
        $$('#durChips .chip', sheet).forEach((c) => c.classList.toggle('active', c === chip));
      });
    });
    $('#tMinutes').addEventListener('input', () => {
      const v = Number($('#tMinutes').value);
      $$('#durChips .chip', sheet).forEach((c) => c.classList.toggle('active', Number(c.dataset.min) === v));
    });
    const fixedCb = $('#tFixed');
    const syncFixed = () => {
      if (fixedCb.checked) {
        if (!$('#tFixedDate').value) $('#tFixedDate').value = toDateInput(Date.now());
        if (!$('#tFixedTime').value) {
          const d = new Date(Date.now() + 60 * MIN);
          d.setMinutes(0, 0, 0);
          $('#tFixedTime').value = pad2(d.getHours()) + ':00';
        }
      }
      $('#fixedFields').hidden = !fixedCb.checked;
    };
    fixedCb.addEventListener('change', syncFixed);
    syncFixed();
    const del = $('#tDelete');
    if (del) del.addEventListener('click', deleteEditingTask);
    const deadlineChips = $('#deadlineChips');
    if (deadlineChips) deadlineChips.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-deadline]') : null;
      if (!btn) return;
      const kind = btn.dataset.deadline;
      const dateInput = $('#tDeadlineDate');
      const timeInput = $('#tDeadlineTime');
      if (!dateInput || !timeInput) return;
      if (kind === 'clear') {
        dateInput.value = '';
        timeInput.value = '';
        return;
      }
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      if (kind === 'tomorrow') d.setDate(d.getDate() + 1);
      else if (kind === 'next-mon') {
        const add = (8 - d.getDay()) % 7 || 7;
        d.setDate(d.getDate() + add);
      }
      dateInput.value = toDateInput(d.getTime());
    });
  }
  function focusQuiet(el) {
    if (!el) return;
    try { el.focus({ preventScroll: true }); } catch (err) { try { el.focus(); } catch (err2) { /* ignore */ } }
  }
  function afterSheetOpen(focusSelector) {
    const sheet = $('#sheet');
    if (!sheet) return;
    sheet.setAttribute('tabindex', '-1');
    sheet.setAttribute('aria-labelledby', 'sheetTitle');
    sheetLastFocus = document.activeElement;
    if (focusSelector) {
      const target = sheet.querySelector(focusSelector);
      if (target) { focusQuiet(target); return; }
    }
    focusQuiet(sheet);
  }
  function afterSheetClose() {
    const prev = sheetLastFocus;
    sheetLastFocus = null;
    if (prev && document.contains(prev)) focusQuiet(prev);
  }
  function onKeydown(e) {
    const overlay = $('#overlay');
    if (!overlay || overlay.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
    if (e.key !== 'Tab') return;
    const sheet = $('#sheet');
    if (!sheet) return;
    const focusable = $$('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])', sheet)
      .filter((el) => !el.disabled && !el.hidden && el.offsetParent !== null);
    if (!focusable.length) { e.preventDefault(); focusQuiet(sheet); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || document.activeElement === sheet || !sheet.contains(document.activeElement)) {
        e.preventDefault(); focusQuiet(last);
      }
    } else if (document.activeElement === last || !sheet.contains(document.activeElement)) {
      e.preventDefault(); focusQuiet(first);
    }
  }
  function onInput(e) {
    const target = e.target;
    if (!target) return;
    if (target.id === 'quickInput') updateQuickPreview();
    else if (target.id === 'taskSearch') {
      taskQuery = target.value;
      doneLimit = DONE_PAGE;
      renderTaskList();
    }
  }
  function onToastClick(e) {
    const btn = e.target && e.target.closest ? e.target.closest('.toast-action') : null;
    if (!btn) return;
    const fn = toastAction && toastAction.fn;
    hideToast();
    if (typeof fn === 'function') fn();
  }
  function bindSheetDrag() {
    const sheet = $('#sheet');
    if (!sheet) return;
    let drag = null;
    sheet.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!e.target || !e.target.closest || !e.target.closest('.sheet-grab')) return;
      if (sheet.scrollTop > 0) return;
      drag = { id: e.pointerId, startY: e.clientY, startX: e.clientX, startT: performance.now(), dy: 0 };
      sheet.classList.add('dragging');
      try { if (sheet.setPointerCapture) sheet.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    sheet.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.startY;
      const dx = e.clientX - drag.startX;
      if (dy < 0) return;
      if (Math.abs(dx) > Math.abs(dy) && dy < 14) return;
      drag.dy = dy;
      sheet.style.transform = 'translateY(' + dy + 'px)';
      const overlay = $('#overlay');
      if (overlay) overlay.style.opacity = String(Math.max(0.35, 1 - dy / 500));
      if (dy > 6 && e.cancelable) e.preventDefault();
    }, { passive: false });
    const finish = (e) => {
      if (!drag || (e.pointerId !== undefined && e.pointerId !== drag.id)) return;
      const dy = drag.dy || 0;
      const dt = Math.max(1, performance.now() - drag.startT);
      const shouldClose = dy > 110 || (dy > 28 && dy / dt > 0.55);
      drag = null;
      sheet.classList.remove('dragging');
      if (shouldClose) { closeSheet(); return; }
      sheet.style.transform = '';
      const overlay = $('#overlay');
      if (overlay) overlay.style.opacity = '';
    };
    sheet.addEventListener('pointerup', finish);
    sheet.addEventListener('pointercancel', finish);
  }
  function closeSheet() {
    const overlay = $('#overlay');
    if (!overlay || overlay.hidden) return;
    const sheet = $('#sheet');
    if (sheet) {
      sheet.style.transform = '';
      sheet.classList.remove('dragging');
    }
    overlay.style.opacity = '';
    overlay.hidden = true;
    $('#sheet').innerHTML = '';
    document.body.classList.remove('no-scroll');
    editingId = null;
    courseSheetOpen = false;
    afterSheetClose();
  }
  function saveTaskForm() {
    const title = $('#tTitle').value.trim();
    if (!title) { toast('请填写任务标题'); return; }
    const minutes = clampInt($('#tMinutes').value, 5, 1440, 60);
    const priorityEl = $('input[name="tPriority"]:checked');
    const priority = priorityEl ? Number(priorityEl.value) : 2;
    const deadline = inputsToTs($('#tDeadlineDate').value, $('#tDeadlineTime').value, 23, 59);
    const earliest = inputsToTs($('#tEarliestDate').value, $('#tEarliestTime').value, 0, 0);
    const splittable = $('#tSplittable').checked;
    let fixedStart = null;
    if ($('#tFixed').checked) {
      const fd = $('#tFixedDate').value;
      if (!fd) { toast('请填写固定日期'); return; }
      fixedStart = inputsToTs(fd, $('#tFixedTime').value, 9, 0);
    }
    const notes = $('#tNotes').value.trim().slice(0, 1000);
    const existing = editingId ? taskById(editingId) : null;

    pushUndo();
    if (existing) {
      existing.title = title;
      existing.minutes = minutes;
      existing.deadline = deadline;
      existing.earliest = earliest;
      existing.priority = priority;
      existing.splittable = splittable;
      existing.fixedStart = fixedStart;
      existing.notes = notes;
      existing.doneMinutes = existing.status === 'done' ? minutes : Math.min(existing.doneMinutes || 0, minutes);
    } else {
      state.tasks.push(normalizeTask({
        id: uid('t'), title, minutes, deadline, earliest, priority, splittable,
        fixedStart, notes, status: 'open', doneMinutes: 0, createdAt: Date.now()
      }));
      taskMode = 'open';
      taskQuery = '';
      doneLimit = DONE_PAGE;
    }
    runPlan(); saveState(); closeSheet();
    render();
    toast(existing ? '已保存并重新排程' : '已添加并排程', { label: '撤销', fn: undo });
  }
  function deleteEditingTask() {
    const t = editingId ? taskById(editingId) : null;
    if (!t) return;
    if (!window.confirm('删除任务「' + t.title + '」？')) return;
    pushUndo();
    state.tasks = state.tasks.filter((x) => x.id !== t.id);
    runPlan(); saveState(); closeSheet(); render();
    toast('已删除任务', { label: '撤销', fn: undo });
  }

  /* ------------------------------ 完成 / 恢复 ------------------------------ */
  function completeBlock(taskId, blockId) {
    const t = taskById(taskId);
    const b = state.blocks.find((x) => x.id === blockId);
    if (!t || !b || t.status === 'done') return;
    const len = Math.max(1, Math.round((b.end - b.start) / MIN));
    pushUndo();
    t.doneMinutes = Math.min(t.minutes, (t.doneMinutes || 0) + len);
    if (t.doneMinutes >= t.minutes) { t.status = 'done'; t.completedAt = Date.now(); }
    runPlan(); saveState(); render();
    toast(t.status === 'done' ? '已完成「' + t.title + '」' : '已记录这一时段，剩余 ' + fmtDur(t.minutes - t.doneMinutes), { label: '撤销', fn: undo });
  }
  function completeTask(taskId) {
    const t = taskById(taskId);
    if (!t || t.status === 'done') return;
    pushUndo();
    t.status = 'done'; t.doneMinutes = t.minutes; t.completedAt = Date.now();
    runPlan(); saveState(); render();
    toast('已完成：' + t.title, { label: '撤销', fn: undo });
  }
  function restoreTask(taskId) {
    const t = taskById(taskId);
    if (!t || t.status !== 'done') return;
    pushUndo();
    t.status = 'open'; t.completedAt = null; t.doneMinutes = 0;
    runPlan(); saveState(); render();
    toast('已恢复到待办，重新排程', { label: '撤销', fn: undo });
  }

  /* ------------------------------ 设置与固定日程 ------------------------------ */
  function saveSettings() {
    const dayStart = $('#sDayStart').value || '08:00';
    const dayEnd = $('#sDayEnd').value || '23:00';
    if (dayStart === dayEnd) { toast('开始和结束时间不能相同'); return; }
    const next = Object.assign({}, state.settings, {
      dayStart, dayEnd,
      horizonDays: clampInt($('#sHorizon').value, 1, 60, 14),
      breakMin: clampInt($('#sBreak').value, 0, 180, 10),
      minChunkMin: clampInt($('#sMinChunk').value, 5, 240, 30),
      includeWeekends: $('#sWeekends').checked
    });
    if (JSON.stringify(next) === JSON.stringify(state.settings)) { toast('规则没有变化'); return; }
    pushUndo();
    state.settings = next;
    runPlan(); saveState(); render();
    toast('规则已保存，日程已重排', { label: '撤销', fn: undo });
  }
  function addFixedEvent() {
    const title = $('#fTitle').value.trim();
    const days = $$('input[name="fdays"]:checked').map((el) => Number(el.value));
    const start = $('#fStart').value || '09:00';
    const end = $('#fEnd').value || '18:00';
    if (!title) { toast('请填写固定日程名称'); return; }
    if (!days.length) { toast('请至少选择一天'); return; }
    if (start === end) { toast('开始和结束时间不能相同'); return; }
    pushUndo();
    state.fixed.push({ id: uid('f'), title, days, start, end });
    runPlan(); saveState(); render();
    toast('已添加固定日程，日程已重排', { label: '撤销', fn: undo });
  }
  function deleteFixed(id) {
    const f = state.fixed.find((x) => x.id === id);
    if (!f) return;
    if (!window.confirm('删除固定日程「' + f.title + '」？')) return;
    pushUndo();
    state.fixed = state.fixed.filter((x) => x.id !== id);
    runPlan(); saveState(); render();
    toast('已删除固定日程', { label: '撤销', fn: undo });
  }

  /* ------------------------------ 一句话解析 + AI ------------------------------ */
  function updateQuickPreview() {
    const input = $('#quickInput');
    const box = $('#quickPreview');
    if (!input || !box) return;
    const text = input.value.trim();
    if (!text) {
      box.classList.remove('show');
      box.innerHTML = '';
      return;
    }
    let parsed = null;
    try { parsed = S.parseQuickAdd(text, Date.now()); } catch (err) { parsed = null; }
    if (!parsed || !parsed.title) parsed = { title: text, minutes: 30, deadline: null, earliest: null, priority: 2, fixedStart: null, splittable: true };
    const tags = [fmtDur(parsed.minutes)];
    if (parsed.fixedStart != null) tags.push('固定 ' + fmtDeadline(parsed.fixedStart));
    if (parsed.deadline != null) tags.push('截止 ' + fmtDeadline(parsed.deadline));
    if (parsed.earliest != null) tags.push('最早 ' + fmtDeadline(parsed.earliest));
    tags.push(PRIORITY_LABEL[parsed.priority] || '中优先');
    if (parsed.splittable === false) tags.push('不拆分');
    if (parsed.deadline == null && parsed.earliest == null && parsed.fixedStart == null) tags.push('自动找空闲');
    box.innerHTML = `<div class="quick-preview-head"><span>将添加</span><em class="quick-mode">${aiReady() ? '提交时由 AI 解析' : '本地解析'}</em></div>
      <div class="quick-preview-title">${esc(parsed.title || text)}</div>
      <div class="quick-preview-tags">${tags.map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</div>`;
    box.classList.add('show');
  }
  async function handleQuickAdd() {
    const input = $('#quickInput');
    if (!input) return;
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    const btn = $('#quickBtn');
    if (btn) { btn.disabled = true; btn.textContent = '解析中'; }
    try {
      let parsed, usedAI = false, aiFailed = false;
      if (aiReady()) {
        try { parsed = await aiParseTask(text); usedAI = true; }
        catch (err) {
          console.warn('AI 解析失败', err);
          parsed = S.parseQuickAdd(text, Date.now());
          aiFailed = true;
        }
      } else {
        parsed = S.parseQuickAdd(text, Date.now());
      }
      if (!parsed || !parsed.title || !String(parsed.title).trim()) parsed = Object.assign(parsed || {}, { title: text.slice(0, 80) });
      pushUndo();
      const t = normalizeTask({
        id: uid('t'), title: parsed.title, minutes: parsed.minutes,
        deadline: parsed.deadline, earliest: parsed.earliest || null,
        priority: parsed.priority, splittable: parsed.splittable !== false,
        fixedStart: parsed.fixedStart || null, notes: parsed.notes || '',
        status: 'open', doneMinutes: 0, createdAt: Date.now()
      });
      state.tasks.push(t);
      taskMode = 'open';
      taskQuery = '';
      doneLimit = DONE_PAGE;
      runPlan(); saveState(); render();
      toast('已添加：' + t.title + ' · ' + fmtDur(t.minutes) + (usedAI ? '（AI）' : (aiFailed ? '（AI 失败，已用本地解析）' : '')), { label: '撤销', fn: undo });
    } catch (err) {
      console.error(err);
      toast('添加失败：' + (err && err.message ? err.message : '未知错误'));
    } finally {
      const nb = $('#quickBtn');
      if (nb) { nb.disabled = false; nb.textContent = '添加'; }
    }
  }
  function extractJSON(text) {
    const raw = String(text || '').trim();
    let candidate = raw;
    const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) candidate = fence[1].trim();
    const a = candidate.indexOf('{'), b = candidate.lastIndexOf('}');
    if (a >= 0 && b > a) candidate = candidate.slice(a, b + 1);
    return JSON.parse(candidate);
  }
  function parseAIDateStr(v, endOfDay) {
    if (v == null || v === '') return null;
    const s = String(v).trim();
    if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(s)) {
      const tz = new Date(s).getTime();
      if (Number.isFinite(tz)) return tz;
    }
    const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/);
    if (m) {
      const hasTime = m[4] != null;
      const h = hasTime ? Number(m[4]) : (endOfDay ? 23 : 0);
      const mi = hasTime ? Number(m[5]) : (endOfDay ? 59 : 0);
      const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, mi, 0, 0).getTime();
      if (Number.isFinite(t)) return t;
    }
    const t = new Date(s).getTime();
    return Number.isFinite(t) ? t : null;
  }
  function normalizeAIParsed(data, originalText) {
    if (!data || typeof data !== 'object') throw new Error('AI 返回格式不正确');
    let title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : originalText;
    const minutes = clampInt(data.minutes, 5, 1440, 30);
    let priority = 2;
    const pv = data.priority;
    if (typeof pv === 'number' && [1, 2, 3].includes(pv)) priority = pv;
    else if (typeof pv === 'string') {
      const p = pv.toLowerCase();
      if (p === 'high' || p === '3' || p === '高') priority = 3;
      else if (p === 'low' || p === '1' || p === '低') priority = 1;
    }
    return {
      title,
      minutes,
      deadline: parseAIDateStr(data.deadline, true),
      earliest: parseAIDateStr(data.earliest, false),
      priority,
      splittable: data.splittable !== false,
      fixedStart: parseAIDateStr(data.fixedStart, false),
      notes: typeof data.notes === 'string' ? data.notes.slice(0, 500) : ''
    };
  }
  function localDateTimeText(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  async function aiParseTask(text) {
    const now = new Date();
    const system = [
      '你是日程助手。把用户的一句话转成一个 JSON 对象。只输出 JSON，不要 Markdown、不要解释。',
      '当前本地时间：' + localDateTimeText(now) + '，' + '周' + '日一二三四五六'[now.getDay()] + '。',
      '字段：',
      'title: 字符串，任务名称（去掉时间和优先级词）；',
      'minutes: 整数，预计分钟数（未提到时用30）；',
      'deadline: 字符串或 null，格式 YYYY-MM-DDTHH:mm（本地时间）。如果只说了日期，用当天 T23:59；没说年份时按最近的未来日期理解；',
      'earliest: 字符串或 null，最早开始时间，格式同上；',
      'priority: 1(低) / 2(中) / 3(高)；',
      'splittable: 布尔，默认为 true；',
      'fixedStart: 字符串或 null，仅当用户明确要求在某个时间点开始时使用；',
      'notes: 字符串，没有就空字符串。',
      '规则：带“前/之前/截止/做完”的时间视为 deadline；带“今天/明天/周X”等的日期以当前本地时间为准。不要编造用户没说的信息。'
    ].join('\n');
    const content = await aiComplete([
      { role: 'system', content: system },
      { role: 'user', content: text }
    ], { temperature: 0, maxTokens: 400 });
    return normalizeAIParsed(extractJSON(content), text);
  }
  async function aiComplete(messages, opts) {
    opts = opts || {};
    if (!aiCfg.key) throw new Error('未填写 API Key');
    const base = String(aiCfg.baseUrl || '').trim().replace(/\/+$/, '');
    if (!base) throw new Error('未填写接口地址');
    const url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
    const body = Object.assign({
      model: aiCfg.model || 'deepseek-chat',
      messages,
      temperature: opts.temperature != null ? opts.temperature : 0,
      stream: false
    }, opts.maxTokens ? { max_tokens: opts.maxTokens } : {});
    const headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + aiCfg.key };
    if (aiUrlInfo(url).opencodeGo) headers['x-opencode-session'] = uid('ses');
    let statusCode = 0;
    let responseText = '';
    const bridge = window.AndroidBridge && typeof window.AndroidBridge.aiPost === 'function' ? window.AndroidBridge : null;
    if (bridge) {
      // Android 版通过原生 HTTP 请求发送 AI 请求，不受浏览器 CORS 限制（OpenCode 等接口必需）。
      try {
        const result = await nativeAiPost(url, headers, JSON.stringify(body));
        statusCode = Number(result.status) || 0;
        responseText = result.body == null ? '' : String(result.body);
        if (!statusCode) throw new Error(result.error || '网络错误');
      } catch (err) {
        throw new Error('网络错误：' + (err && err.message ? err.message : '未知错误'));
      }
    } else {
      try {
        const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
        statusCode = res.status;
        responseText = await res.text();
      } catch (err) {
        if (aiUrlInfo(url).opencode) throw new Error('OpenCode 接口不允许浏览器跨域，请使用 Android 版（或支持 CORS 的代理）');
        throw new Error('网络错误或接口不允许跨域');
      }
    }
    if (statusCode < 200 || statusCode >= 300) {
      throw new Error('HTTP ' + statusCode + (responseText ? '：' + responseText.slice(0, 120) : ''));
    }
    if (!responseText) throw new Error('AI 返回为空');
    let data;
    try { data = JSON.parse(responseText); } catch (err) { throw new Error('AI 返回不是 JSON'); }
    const choice = data && data.choices && data.choices[0];
    let content = choice && choice.message ? choice.message.content : '';
    if (Array.isArray(content)) content = content.map((c) => (typeof c === 'string' ? c : (c && c.text) || '')).join('');
    if (!content) throw new Error('AI 返回为空');
    return content;
  }
  function saveAISettings() {
    aiCfg = {
      enabled: $('#aiEnabled').checked,
      baseUrl: ($('#aiBase').value || '').trim() || DEFAULT_AI.baseUrl,
      model: ($('#aiModel').value || '').trim() || DEFAULT_AI.model,
      key: ($('#aiKey').value || '').trim()
    };
    persistAI();
    render();
    toast(aiCfg.enabled ? (aiCfg.key ? 'AI 设置已保存' : '已保存，但还没填写 API Key') : 'AI 已关闭');
  }
  async function testAI() {
    const testCfg = {
      enabled: true,
      baseUrl: ($('#aiBase').value || '').trim() || DEFAULT_AI.baseUrl,
      model: ($('#aiModel').value || '').trim() || DEFAULT_AI.model,
      key: ($('#aiKey').value || '').trim()
    };
    if (!testCfg.key) { toast('请先填写 API Key'); return; }
    const prev = aiCfg;
    aiCfg = testCfg;
    toast('正在测试 AI 连接…');
    try {
      const content = await aiComplete([{ role: 'user', content: '只回复两个字母：OK' }], { temperature: 0, maxTokens: 8 });
      toast('连接成功：' + String(content).trim().slice(0, 24));
    } catch (err) {
      console.warn(err);
      toast('连接失败：' + String(err && err.message ? err.message : err).slice(0, 100));
    } finally {
      aiCfg = prev;
    }
  }

  /* ------------------------------ 导入导出 ------------------------------ */
  function download(name, content, mime) {
    const bridge = nativeBridge();
    if (bridge && typeof bridge.saveFile === 'function') {
      try { bridge.saveFile(name, String(content), mime || 'application/octet-stream'); return; } catch (err) { console.warn('原生保存失败', err); }
    }
    const blob = new Blob([content], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  function exportJSON() {
    const payload = {
      version: 2, exportedAt: Date.now(),
      settings: state.settings, fixed: state.fixed, tasks: state.tasks
    };
    download('今日有鱼-备份-' + dateStamp() + '.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    toast('已导出备份到“下载”目录');
  }
  function exportICS() {
    const ics = S.buildICS(state.blocks, state.tasks, Date.now());
    if (ics.indexOf('BEGIN:VEVENT') < 0) { toast('还没有已排的日程，先添加任务'); return; }
    download('排程-' + dateStamp() + '.ics', ics, 'text/calendar;charset=utf-8');
    toast('已导出 .ics，用系统日历打开即可导入');
  }
  async function importJSON(file) {
    try {
      const text = await file.text();
      let data;
      try { data = JSON.parse(text); }
      catch (err) { toast('文件不是有效的 JSON'); return; }
      if (!data || !Array.isArray(data.tasks)) { toast('这不是今日有鱼的备份文件'); return; }
      if (!window.confirm('导入会覆盖当前全部任务和设置，继续吗？')) return;
      pushUndo();
      state = normalizeState(data);
      runPlan(); saveState(); render();
      toast('备份已导入', { label: '撤销', fn: undo });
    } catch (err) {
      toast('导入失败：' + (err && err.message ? err.message : '未知错误'));
    }
  }

  /* ------------------------------ 事件 ------------------------------ */
  function onClick(e) {
    if (e.target && e.target.id === 'overlay') { closeSheet(); return; }
    const closeBtn = e.target.closest('[data-close]');
    if (closeBtn) { closeSheet(); return; }
    const tabBtn = e.target.closest('.tab');
    if (tabBtn) { switchTab(tabBtn.dataset.tab); return; }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    switch (action) {
      case 'open-add': openTaskSheet(null); break;
      case 'edit-task': openTaskSheet(el.dataset.task); break;
      case 'complete-block': completeBlock(el.dataset.task, el.dataset.block); break;
      case 'complete-task': completeTask(el.dataset.task); break;
      case 'restore-task': restoreTask(el.dataset.task); break;
      case 'task-mode':
        taskMode = el.dataset.mode === 'done' ? 'done' : 'open';
        taskQuery = '';
        doneLimit = DONE_PAGE;
        renderTasks();
        break;
      case 'more-done':
        doneLimit += DONE_PAGE;
        renderTaskList();
        break;
      case 'delete-fixed': deleteFixed(el.dataset.id); break;
      case 'enable-notif': enableNotifications(); break;
      case 'test-ai': testAI(); break;
      case 'fill-ai-provider': {
        const base = $('#aiBase');
        const model = $('#aiModel');
        if (base) base.value = el.dataset.url || '';
        if (model) model.value = el.dataset.model || '';
        toast('已填入 ' + (el.dataset.providerName || '服务') + ' 地址和示例模型，请填写 API Key');
        break;
      }
      case 'export-json': exportJSON(); break;
      case 'export-ics': exportICS(); break;
      case 'import-json': {
        const f = $('#importFile');
        if (f) f.click();
        break;
      }
      case 'undo': undo(); break;
      case 'goto-ai':
        switchTab('settings');
        setTimeout(() => { const card = $('#aiCard'); if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
        break;
      case 'open-courses': openCourseSheet(); break;
      case 'import-course-text': importCourseTextLocal(); break;
      case 'import-course-ai': importCourseAIText(); break;
      case 'choose-course-file': {
        const f = $('#courseFile');
        if (f) f.click();
        break;
      }
      case 'delete-course': deleteCourse(el.dataset.id); break;
      case 'clear-courses': clearCourses(); break;
      case 'set-theme': setTheme(el.dataset.theme); break;
      case 'jump-settings': {
        const target = document.getElementById(el.dataset.target || '');
        if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      }
      case 'pick-launcher-icon': {
        const b = nativeBridge();
        if (b && typeof b.pickLauncherIcon === 'function') b.pickLauncherIcon();
        break;
      }
      case 'select-day':
        selDay = startOfDay(Number(el.dataset.day));
        followToday = selDay === startOfDay(Date.now());
        render();
        break;
      case 'prev-week':
        selDay = startOfDay((selDay == null ? Date.now() : selDay) - 7 * DAY);
        followToday = false;
        render();
        break;
      case 'next-week':
        selDay = startOfDay((selDay == null ? Date.now() : selDay) + 7 * DAY);
        followToday = false;
        render();
        break;
      case 'go-today':
        selDay = startOfDay(Date.now());
        followToday = true;
        render();
        break;
      default: break;
    }
  }
  function onSubmit(e) {
    const form = e.target;
    if (!form || !form.id) return;
    switch (form.id) {
      case 'quickForm': e.preventDefault(); handleQuickAdd(); break;
      case 'settingsForm': e.preventDefault(); saveSettings(); break;
      case 'fixedForm': e.preventDefault(); addFixedEvent(); break;
      case 'aiForm': e.preventDefault(); saveAISettings(); break;
      case 'taskForm': e.preventDefault(); saveTaskForm(); break;
      case 'courseManualForm': e.preventDefault(); addManualCourse(); break;
      case 'periodForm': e.preventDefault(); savePeriodTimes(); break;
      default: break;
    }
  }
  function onChange(e) {
    if (e.target && e.target.name === 'colorMode' && e.target.value) {
      prefs.mode = ['auto', 'light', 'dark'].includes(e.target.value) ? e.target.value : 'auto';
      savePrefs();
      applyPrefs();
      return;
    }
    if (e.target && e.target.id === 'importFile' && e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      e.target.value = '';
      importJSON(file);
      return;
    }
    if (e.target && e.target.id === 'courseFile' && e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      e.target.value = '';
      handleCourseFile(file);
      return;
    }
    if (e.target && e.target.id === 'courseTerm') {
      updateCourseTermHint();
    }
  }
  function onVisibility() {
    if (document.visibilityState !== 'visible') return;
    updateHeader();
    if (Date.now() - lastPlanAt > 60000) {
      const active = document.activeElement;
      const typing = active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
      const sheetOpen = $('#overlay') && !$('#overlay').hidden;
      runPlan(); saveState();
      if (!typing && !sheetOpen) render();
      lastPlanAt = Date.now();
    }
  }
  function bind() {
    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKeydown);
    document.addEventListener('visibilitychange', onVisibility);
    $('#fabAdd').addEventListener('click', () => openTaskSheet(null));
    $('#undoBtn').addEventListener('click', undo);
    const toastEl = $('#toast');
    if (toastEl) toastEl.addEventListener('click', onToastClick);
    bindSheetDrag();
  }
  function init() {
    state = loadState();
    applyPrefs();
    selDay = startOfDay(Date.now());
    if (darkMedia) {
      const onSchemeChange = () => { if (prefs.mode === 'auto') applyPrefs(); };
      if (typeof darkMedia.addEventListener === 'function') darkMedia.addEventListener('change', onSchemeChange);
      else if (typeof darkMedia.addListener === 'function') darkMedia.addListener(onSchemeChange);
    }
    runPlan();
    saveState();
    bind();
    render();
    setInterval(updateHeader, 30000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // Android WebView 桥接回调
  window.__nativeBack = function () {
    const overlay = $('#overlay');
    if (overlay && !overlay.hidden) { closeSheet(); return true; }
    return false;
  };
  window.__onNativeNotificationPermission = function (granted) {
    setupReminders();
    if (tab === 'settings') render();
    toast(granted ? '已允许通知，到点由系统提醒' : '通知未开启，可在系统设置里允许');
  };
  window.__onLauncherIconChanged = function () {
    if (tab === 'settings') render();
  };

  // 注册 Service Worker（离线缓存）；原生 App 内资源已经离线打包，跳过以避免拦截冲突
  if ('serviceWorker' in navigator && !nativeBridge()) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service Worker 注册失败', err));
    });
  }
})();
