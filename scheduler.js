/* 今日有鱼 - 排程引擎（纯函数，可离线运行，也可在 Node 中测试） */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.Scheduler = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIN = 60000;
  const DAY = 86400000;
  const DEFAULT_SETTINGS = {
    dayStart: '08:00',
    dayEnd: '23:00',
    breakMin: 10,
    minChunkMin: 30,
    horizonDays: 14,
    includeWeekends: true
  };
  const DEFAULT_PERIOD_TIMES = [
    { start: '08:00', end: '08:45' },
    { start: '08:55', end: '09:40' },
    { start: '10:00', end: '10:45' },
    { start: '10:55', end: '11:40' },
    { start: '14:00', end: '14:45' },
    { start: '14:55', end: '15:40' },
    { start: '16:00', end: '16:45' },
    { start: '16:55', end: '17:40' },
    { start: '19:00', end: '19:45' },
    { start: '19:55', end: '20:40' },
    { start: '20:50', end: '21:35' },
    { start: '21:45', end: '22:30' }
  ];
  const PRIO_BOOST = { 1: 0, 2: 4 * 60 * MIN, 3: 12 * 60 * MIN };
  const PRIO_PSEUDO = { 1: 10 * DAY, 2: 5 * DAY, 3: 2 * DAY };

  function pad2(n) { return String(n).padStart(2, '0'); }
  function startOfDay(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function roundUp(ts, step) { return Math.ceil(ts / step) * step; }
  function hmToMs(str) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || '').trim());
    if (!m) return 0;
    return (Number(m[1]) * 60 + Number(m[2])) * MIN;
  }
  // 第1周从 termStart 当天起算 7 天为一周（文字导入的学期通常以第1周周一为 termStart）
  function weekNumberFor(dayStart, termStart) {
    return Math.floor((startOfDay(dayStart) - startOfDay(termStart)) / (7 * DAY)) + 1;
  }
  function overlaps(a, b, c, d) { return a < d && b > c; }
  function mergeIntervals(list) {
    const arr = list.filter((iv) => iv[1] > iv[0]).sort((x, y) => x[0] - y[0]);
    const out = [];
    for (const iv of arr) {
      const last = out[out.length - 1];
      if (last && iv[0] <= last[1]) { if (iv[1] > last[1]) last[1] = iv[1]; }
      else out.push([iv[0], iv[1]]);
    }
    return out;
  }
  function subtractInterval(avail, bs, be) {
    const out = [];
    for (const [s, e] of avail) {
      if (be <= s || bs >= e) { out.push([s, e]); continue; }
      if (bs > s) out.push([s, Math.min(bs, e)]);
      if (be < e) out.push([Math.max(be, s), e]);
    }
    return out;
  }
  function intervalInside(avail, s, e) {
    for (const [a, b] of avail) {
      if (a <= s && b >= e) return true;
      if (a > s) break;
    }
    return false;
  }
  function constrain(avail, from, to) {
    const out = [];
    for (const [s, e] of avail) {
      const a = Math.max(s, from), b = Math.min(e, to);
      if (b > a) out.push([a, b]);
    }
    return out;
  }
  let idCounter = 0;
  function makeId(prefix) {
    idCounter = (idCounter + 1) % 100000;
    return (prefix || 'b') + '_' + Date.now().toString(36) + idCounter.toString(36) + Math.random().toString(36).slice(2, 5);
  }

  /* ------------------------------------------------------------
   * 排程主函数
   * state: { settings, tasks, fixed, blocks }
   * 返回: { blocks, conflicts, generatedAt, planStart, horizonEnd }
   * ------------------------------------------------------------ */
  function plan(state, nowArg) {
    const now = nowArg == null ? Date.now() : nowArg;
    const settings = Object.assign({}, DEFAULT_SETTINGS, (state && state.settings) || {});
    settings.breakMin = Math.max(0, Number(settings.breakMin) || 0);
    settings.minChunkMin = Math.max(5, Number(settings.minChunkMin) || 30);
    settings.horizonDays = Math.max(1, Math.min(60, Number(settings.horizonDays) || 14));
    const tasks = Array.isArray(state && state.tasks) ? state.tasks : [];
    const fixed = Array.isArray(state && state.fixed) ? state.fixed : [];
    const oldBlocks = Array.isArray(state && state.blocks) ? state.blocks : [];
    const planStart = roundUp(now, 5 * MIN);
    const today0 = startOfDay(now);
    const horizonEnd = today0 + settings.horizonDays * DAY;
    const conflicts = {};
    const outBlocks = [];
    const taskById = new Map(tasks.map((t) => [t.id, t]));

    // 每天可用时段
    const windows = [];
    for (let d = today0; d < horizonEnd; d += DAY) {
      const wd = new Date(d).getDay();
      if (!settings.includeWeekends && (wd === 0 || wd === 6)) continue;
      const a = d + hmToMs(settings.dayStart);
      let b = d + hmToMs(settings.dayEnd);
      if (b <= a) b += DAY; // 跨夜
      const s = Math.max(a, planStart), e = Math.min(b, horizonEnd);
      if (e > s) windows.push([s, e]);
    }
    let availability = mergeIntervals(windows);

    // 固定日程（每周重复）
    const fixedIntervals = [];
    for (const ev of fixed) {
      if (!ev || !Array.isArray(ev.days) || !ev.days.length) continue;
      const a = hmToMs(ev.start), bRaw = hmToMs(ev.end);
      const b = bRaw <= a ? bRaw + DAY : bRaw;
      for (let d = today0; d < horizonEnd; d += DAY) {
        if (!ev.days.includes(new Date(d).getDay())) continue;
        if (ev.weeks && ev.weeks.length && ev.termStart != null) {
          const wk = weekNumberFor(d, ev.termStart);
          if (wk < 1 || !ev.weeks.includes(wk)) continue;
        }
        const s = d + a, e = d + b;
        if (e > planStart && s < horizonEnd) fixedIntervals.push([s, e]);
      }
    }
    const busy = fixedIntervals.slice();

    // 固定时间的任务（不会被移动）
    const lockedIntervals = [];
    for (const t of tasks) {
      if (!t || t.status === 'done' || t.fixedStart == null) continue;
      const remMin = Math.max(0, Math.round(Number(t.minutes) || 0) - Math.round(Number(t.doneMinutes) || 0));
      if (remMin <= 0) continue;
      const start = Number(t.fixedStart), end = start + remMin * MIN;
      if (end <= planStart) {
        conflicts[t.id] = { type: 'locked-missed', reason: '固定时间已过，请重新安排', shortfallMin: remMin };
        continue;
      }
      if (start >= horizonEnd) {
        conflicts[t.id] = { type: 'beyond-horizon', reason: '固定时间超出规划范围', shortfallMin: remMin };
        continue;
      }
      const s = Math.max(start, planStart), e = Math.min(end, horizonEnd);
      if (e > s) { busy.push([s, e]); lockedIntervals.push({ task: t, s, e, start, end }); }
      outBlocks.push({ id: 'lock_' + t.id, taskId: t.id, start, end });
    }
    for (let i = 0; i < lockedIntervals.length; i++) {
      const a = lockedIntervals[i];
      if (conflicts[a.task.id]) continue;
      let clash = lockedIntervals.some((b, j) => j !== i && overlaps(a.s, a.e, b.s, b.e));
      if (!clash) clash = fixedIntervals.some((f) => overlaps(a.s, a.e, f[0], f[1]));
      if (!clash) {
        clash = oldBlocks.some((b) => b && b.taskId !== a.task.id && b.start <= now && b.end > now &&
          overlaps(a.s, a.e, Math.max(b.start, planStart), b.end));
      }
      if (clash) conflicts[a.task.id] = { type: 'overlap', reason: '与固定日程或其他固定任务时间重叠' };
    }

    // 正在进行中的时段：固定不动，并占用剩余时间
    const pins = [];
    const keptByTask = new Map();
    for (const b of oldBlocks) {
      if (!b || b.taskId == null) continue;
      const t = taskById.get(b.taskId);
      if (!t || t.status === 'done' || t.fixedStart != null) continue;
      if (b.start <= now && b.end > now) {
        pins.push(b);
        if (b.end > planStart) busy.push([planStart, b.end + settings.breakMin * MIN]);
        outBlocks.push({ id: b.id || makeId('b'), taskId: t.id, start: b.start, end: b.end });
      } else if (b.start > now && b.end <= horizonEnd) {
        const arr = keptByTask.get(t.id);
        if (arr) arr.push(b); else keptByTask.set(t.id, [b]);
      }
    }

    for (const [s, e] of mergeIntervals(busy)) availability = subtractInterval(availability, s, e);

    function remainingFor(t) {
      let rem = Math.max(0, Math.round(Number(t.minutes) || 0) - Math.round(Number(t.doneMinutes) || 0));
      for (const p of pins) {
        if (p.taskId !== t.id) continue;
        const from = Math.max(p.start, now, planStart);
        if (p.end > from) rem -= (p.end - from) / MIN;
      }
      return Math.max(0, Math.round(rem));
    }
    function urgency(t) {
      const prio = [1, 2, 3].includes(t.priority) ? t.priority : 2;
      const deadline = t.deadline != null ? Number(t.deadline) : now + (PRIO_PSEUDO[prio] || 5 * DAY);
      return deadline - (PRIO_BOOST[prio] || 0);
    }

    const queue = tasks
      .filter((t) => t && t.status !== 'done' && t.fixedStart == null && remainingFor(t) > 0)
      .sort((a, b) => {
        const d = urgency(a) - urgency(b);
        if (d) return d;
        const p = (b.priority || 2) - (a.priority || 2);
        if (p) return p;
        return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
      });

    for (const t of queue) {
      const deadline = t.deadline != null ? Number(t.deadline) : null;
      const earliest = Math.max(t.earliest != null ? Number(t.earliest) : 0, planStart);
      const limit = Math.min(deadline != null ? deadline : Infinity, horizonEnd);
      const rem = remainingFor(t);

      // 若原有安排仍然有效则尽量保留（时间稳定的关键）
      const keptCandidates = (keptByTask.get(t.id) || []).slice().sort((a, b) => a.start - b.start);
      const validKept = [];
      for (const b of keptCandidates) {
        const bs = Number(b.start), be = Number(b.end);
        if (!(be > bs)) continue;
        if (bs < earliest || be > limit) continue;
        if (!intervalInside(availability, bs, be)) continue;
        validKept.push({ id: b.id || makeId('b'), start: bs, end: be });
      }
      let keptTotal = 0;
      for (const b of validKept) {
        if (keptTotal >= rem) break;
        const len = Math.round((b.end - b.start) / MIN);
        const take = Math.min(len, rem - keptTotal);
        if (take <= 0) break;
        const s = b.start, e = s + take * MIN;
        if (!intervalInside(availability, s, e)) continue;
        availability = subtractInterval(availability, s, e);
        availability = subtractInterval(availability, e, e + settings.breakMin * MIN);
        keptTotal += take;
        outBlocks.push({ id: take === len ? b.id : makeId('b'), taskId: t.id, start: s, end: e });
      }

      let remaining = rem - keptTotal;
      let guard = 0;
      while (remaining > 0 && guard++ < 500) {
        const cand = constrain(availability, earliest, limit);
        if (!cand.length) break;
        if (t.splittable === false) {
          const needMs = remaining * MIN;
          const seg = cand.find(([s, e]) => e - s >= needMs);
          if (!seg) break;
          const s = seg[0], e = s + needMs;
          availability = subtractInterval(availability, s, e);
          availability = subtractInterval(availability, e, e + settings.breakMin * MIN);
          outBlocks.push({ id: makeId('b'), taskId: t.id, start: s, end: e });
          remaining = 0;
        } else {
          const minChunkMs = settings.minChunkMin * MIN;
          // 能整块放进某个空闲时段时，优先整块安排，避免被切出零碎尾段
          const whole = cand.find(([s, e]) => e - s >= remaining * MIN);
          if (whole) {
            const s = whole[0], e = s + remaining * MIN;
            availability = subtractInterval(availability, s, e);
            availability = subtractInterval(availability, e, e + settings.breakMin * MIN);
            outBlocks.push({ id: makeId('b'), taskId: t.id, start: s, end: e });
            remaining = 0;
            continue;
          }
          const needAtLeast = Math.min(minChunkMs, remaining * MIN);
          const seg = cand.find(([s, e]) => e - s >= needAtLeast);
          if (!seg) break;
          const segLen = seg[1] - seg[0];
          const take = Math.min(segLen, remaining * MIN);
          const s = seg[0], e = s + take;
          availability = subtractInterval(availability, s, e);
          availability = subtractInterval(availability, e, e + settings.breakMin * MIN);
          outBlocks.push({ id: makeId('b'), taskId: t.id, start: s, end: e });
          remaining = Math.max(0, Math.round((remaining * MIN - take) / MIN));
        }
      }

      if (remaining > 0) {
        let reason;
        if (deadline != null && deadline <= now) reason = '已超过截止时间，未安排';
        else if (deadline != null) reason = '截止前可用时间不足';
        else reason = '规划期内可用时间不足';
        conflicts[t.id] = { type: 'shortfall', shortfallMin: remaining, reason, scheduledMin: rem - remaining };
      }
    }

    outBlocks.sort((a, b) => a.start - b.start || a.end - b.end);
    return { blocks: outBlocks, conflicts, generatedAt: now, planStart, horizonEnd };
  }

  /* ------------------------------------------------------------
   * 一句话解析（本地规则，完全离线）
   * 例：写周报 2小时 周五18点前 重要
   * ------------------------------------------------------------ */
  const WEEKDAY = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 };
  const CN_DIGIT = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };

  function cnToNumber(str) {
    str = String(str || '').trim();
    if (!str) return NaN;
    if (/^\d+(?:\.\d+)?$/.test(str)) return Number(str);
    if (str === '半') return 0.5;
    let total = 0, num = 0, seen = false;
    for (const ch of str) {
      if (ch === '十') { total += (num || 1) * 10; num = 0; seen = true; }
      else if (CN_DIGIT[ch] != null) { num = CN_DIGIT[ch]; seen = true; }
      else return NaN;
    }
    return seen ? total + num : NaN;
  }

  function takeDuration(text) {
    const patterns = [
      { re: /(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*个?\s*半\s*(?:小时|钟头)/, calc: (m) => cnToNumber(m[1]) * 60 + 30 },
      { re: /(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(?:小时|钟头)\s*半/, calc: (m) => cnToNumber(m[1]) * 60 + 30 },
      { re: /(\d+(?:\.\d+)?|半|[一二两三四五六七八九十]+)\s*个?\s*(?:小时|钟头|h(?![a-zA-Z]))/i, calc: (m) => cnToNumber(m[1]) * 60 },
      { re: /(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(?:分钟|min(?:ute)?s?|m(?![a-zA-Z]))/i, calc: (m) => cnToNumber(m[1]) },
      { re: /(\d+|[一二两三四五六七八九十]+)\s*刻钟/, calc: (m) => cnToNumber(m[1]) * 15 }
    ];
    let total = 0, found = false, work = text;
    for (const p of patterns) {
      let m;
      while ((m = p.re.exec(work))) {
        const val = p.calc(m);
        if (!Number.isFinite(val) || val <= 0) break;
        total += val; found = true;
        work = work.slice(0, m.index) + ' ' + work.slice(m.index + m[0].length);
      }
    }
    return { minutes: found ? total : null, rest: work };
  }

  function takeDeadline(text, now) {
    let work = text;
    let date = null;
    let time = null;
    let hasTime = false;
    let specified = false;
    let nightHint = false;
    const nowD = new Date(now);
    const today = startOfDay(now);
    const take = (re, fn) => {
      const m = re.exec(work);
      if (!m) return null;
      const res = fn(m);
      work = work.slice(0, m.index) + ' ' + work.slice(m.index + m[0].length);
      return res;
    };
    function validDate(y, mo, da) {
      const d = new Date(y, mo - 1, da);
      return d.getFullYear() === y && d.getMonth() === mo - 1 && d.getDate() === da;
    }
    function setDate(y, mo, da) {
      if (!validDate(y, mo, da)) return false;
      date = [y, mo, da];
      return true;
    }
    function setByOffset(offsetDays) {
      const d = new Date(today + offsetDays * DAY);
      return setDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
    }
    function setByMonthDay(mo, da) {
      let y = nowD.getFullYear();
      if (new Date(y, mo - 1, da).getTime() < today) y += 1;
      return setDate(y, mo, da);
    }

    // 日期：先长后短，避免部分匹配
    if (!date) take(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?/, (m) => setDate(Number(m[1]), Number(m[2]), Number(m[3])));
    if (!date) take(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/, (m) => setByMonthDay(Number(m[1]), Number(m[2])));
    if (!date) take(/(\d{1,2})\s*[/-]\s*(\d{1,2})(?!\d)/, (m) => setByMonthDay(Number(m[1]), Number(m[2])));
    if (!date) take(/(\d+)\s*(?:天后|天内|日内|天后内)/, (m) => setByOffset(Number(m[1])));
    if (!date) take(/(大后天|后天|明天|明日|今天|今日|今晚|明晚)/, (m) => {
      if (m[1] === '今晚' || m[1] === '明晚') nightHint = true;
      const offsets = { '今天': 0, '今日': 0, '今晚': 0, '明天': 1, '明日': 1, '明晚': 1, '后天': 2, '大后天': 3 };
      return setByOffset(offsets[m[1]] || 0);
    });
    if (!date) take(/(下(?:个)?(?:周|星期|礼拜)\s*[一二三四五六日天])/, (m) => {
      const target = WEEKDAY[m[0].slice(-1)];
      const daysSinceMon = (nowD.getDay() + 6) % 7;
      const thisMonday = today - daysSinceMon * DAY;
      const targetMonIdx = (target + 6) % 7;
      const d = new Date(thisMonday + 7 * DAY + targetMonIdx * DAY);
      return setDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
    });
    if (!date) take(/周末|这周末|本周末/, () => {
      const add = (7 - nowD.getDay()) % 7;
      const d = new Date(today + add * DAY);
      return setDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
    });
    if (!date) take(/(?:这|本)?(?:周|星期|礼拜)\s*[一二三四五六日天]/, (m) => {
      const target = WEEKDAY[m[0].slice(-1)];
      const add = (target - nowD.getDay() + 7) % 7;
      const d = new Date(today + add * DAY);
      return setDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
    });
    if (!date) take(/本?月底/, () => {
      const d = new Date(nowD.getFullYear(), nowD.getMonth() + 1, 0);
      return setDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
    });

    // 时间：18点 / 18:30 / 下午3点半 / 周五18点前 / 下午三点前
    const timeRe = /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|今晚|明晚)?\s*(\d{1,2})\s*(?:[:：](\d{2})|点\s*(半)?\s*(\d{1,2})?\s*分?|时\s*(半)?)\s*(?:之前|以前|前)?/;
    let tm = timeRe.exec(work);
    let cnTime = false;
    if (!tm) {
      // 中文数字时间需要时段词（如“下午三点”）或“今晚/明晚”的提示；避免把“今天有一点忙”误判为 1 点。
      const cnTimeRe = /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|今晚|明晚)?\s*([零〇一二两三四五六七八九十]{1,3})\s*(?:点|时)\s*(半)?\s*(?:(\d{1,2})\s*分?)?\s*(?:之前|以前|前)?/;
      const cm = cnTimeRe.exec(work);
      if (cm && (cm[1] || nightHint)) { tm = cm; cnTime = true; }
    }
    if (tm) {
      let h = cnTime ? cnToNumber(tm[2]) : Number(tm[2]);
      let mi = 0;
      if (cnTime) {
        if (tm[3] === '半') mi = 30;
        else if (tm[4] != null) mi = Number(tm[4]);
      } else {
        if (tm[3] != null) mi = Number(tm[3]);
        else if (tm[4] === '半' || tm[6] === '半') mi = 30;
        else if (tm[5] != null) mi = Number(tm[5]);
      }
      const period = tm[1] || (nightHint ? '晚上' : '');
      if (period === '下午' || period === '傍晚' || period === '晚上' || period === '夜里' || period === '今晚' || period === '明晚') {
        if (h < 12) h += 12;
      } else if (period === '中午') {
        if (h < 11) h += 12;
      } else if (period === '凌晨') {
        if (h === 12) h = 0;
      }
      if (Number.isFinite(h) && h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
        time = { h, mi };
        hasTime = true;
        work = work.slice(0, tm.index) + ' ' + work.slice(tm.index + tm[0].length);
      }
    }

    let deadline = null;
    if (date) {
      specified = true;
      if (time) deadline = new Date(date[0], date[1] - 1, date[2], time.h, time.mi).getTime();
      else deadline = new Date(date[0], date[1] - 1, date[2], 23, 59).getTime();
    } else if (time) {
      specified = true;
      let d = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), time.h, time.mi);
      if (d.getTime() <= now) d = new Date(d.getTime() + DAY);
      deadline = d.getTime();
      if (!hasTime) hasTime = true;
    }
    return { deadline, hasTime, specified, rest: work };
  }

  function cleanTitle(s) {
    let out = String(s || '')
      .replace(/[，,。;；]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    out = out.replace(/^(?:请|帮我|给|在)\s+/, '');
    out = out.replace(/^(?:前|之前|以前|截止|大概|大约|约|需要|要)\s*/, '');
    out = out.replace(/^[\s\-–—:：、]+|[\s\-–—:：、]+$/g, '');
    out = out.replace(/\s*(?:之前|以前|截止|前)$/, '');
    out = out.replace(/^[\s\-–—:：、]+|[\s\-–—:：、]+$/g, '');
    return out || '未命名任务';
  }

  function parseQuickAdd(text, nowArg) {
    const now = nowArg == null ? Date.now() : nowArg;
    const original = String(text || '').trim();
    let work = original;

    const dur = takeDuration(work);
    work = dur.rest;

    const dl = takeDeadline(work, now);
    work = dl.rest;

    let priority = 2;
    const lowRe = /(?:不紧急|不急|低优先级|随手|抽空)/;
    const highRe = /(?:非常|很|特别)?(?:紧急|重要|加急)|优先|!|！/g;
    if (lowRe.test(work)) {
      priority = 1;
      work = work.replace(lowRe, ' ');
    } else if (highRe.test(work)) {
      priority = 3;
      work = work.replace(highRe, ' ');
    }

    const title = cleanTitle(work);
    let minutes = dur.minutes != null ? Math.round(dur.minutes) : 30;
    if (minutes < 5) minutes = 5;
    if (minutes > 1440) minutes = 1440;

    return {
      title,
      minutes,
      deadline: dl.deadline,
      earliest: null,
      priority,
      splittable: true,
      fixedStart: null,
      notes: '',
      parsed: {
        durationSpecified: dur.minutes != null,
        deadlineSpecified: dl.specified,
        deadlineHasTime: dl.hasTime,
        sourceText: original
      }
    };
  }

  /* ------------------------------------------------------------ */
  function formatDuration(minutes) {
    minutes = Math.max(0, Math.round(Number(minutes) || 0));
    const h = Math.floor(minutes / 60), m = minutes % 60;
    if (h && m) return h + '小时' + m + '分钟';
    if (h) return h + '小时';
    return m + '分钟';
  }

  function icsStamp(ts) {
    const d = new Date(ts);
    return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) + 'T' +
      pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + 'Z';
  }
  function icsEscape(str) {
    return String(str == null ? '' : str)
      .replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }
  function buildICS(blocks, tasks, nowArg) {
    const now = nowArg == null ? Date.now() : nowArg;
    const map = new Map((tasks || []).map((t) => [t.id, t]));
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AutoSchedule//CN', 'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH', 'X-WR-CALNAME:今日有鱼'
    ];
    for (const b of (blocks || []).slice().sort((x, y) => x.start - y.start)) {
      const t = map.get(b.taskId);
      if (!t) continue;
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + b.taskId + '-' + b.start + '@autoschedule');
      lines.push('DTSTAMP:' + icsStamp(now));
      lines.push('DTSTART:' + icsStamp(b.start));
      lines.push('DTEND:' + icsStamp(b.end));
      lines.push('SUMMARY:' + icsEscape(t.title || '任务'));
      if (t.notes) lines.push('DESCRIPTION:' + icsEscape(t.notes));
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  /* ------------------------------------------------------------
   * 课程表：周次解析 / 文字解析
   * 每行一节课：高等数学 周一 1-2节 1-16周 教A101 张老师
   * ------------------------------------------------------------ */
  function parseWeeksText(text) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return { weeks: null, matched: false, parity: null };
    let parity = null;
    if (/单\s*周?/.test(raw)) parity = 'odd';
    else if (/双\s*周?/.test(raw)) parity = 'even';
    const nums = [];
    const re = /(\d{1,2})(?:\s*[-–—~至到]\s*(\d{1,2}))?/g;
    let m;
    while ((m = re.exec(raw))) {
      const a = Number(m[1]);
      const b = m[2] != null ? Number(m[2]) : a;
      const lo = Math.min(a, b), hi = Math.max(a, b);
      for (let w = lo; w <= hi && w <= 60; w++) if (w >= 1) nums.push(w);
    }
    if (!nums.length) {
      if (parity) {
        const arr = [];
        for (let w = 1; w <= 16; w++) if (parity === 'odd' ? w % 2 === 1 : w % 2 === 0) arr.push(w);
        return { weeks: arr, matched: true, parity };
      }
      const every = /^(?:每周|全周|每周都|不限|每周重复)$/.test(raw);
      return { weeks: null, matched: every, parity: null };
    }
    let weeks = Array.from(new Set(nums)).sort((a, b) => a - b);
    if (parity) weeks = weeks.filter((w) => (parity === 'odd' ? w % 2 === 1 : w % 2 === 0));
    return { weeks: weeks.length ? weeks : null, matched: true, parity };
  }

  function formatWeeks(weeks) {
    if (!weeks || !weeks.length) return '每周';
    const sorted = Array.from(new Set(weeks)).filter((w) => w >= 1).sort((a, b) => a - b);
    if (!sorted.length) return '每周';
    const step2 = sorted.length >= 2 && sorted.every((w, i) => i === 0 || w === sorted[i - 1] + 2);
    const allOdd = step2 && sorted.every((w) => w % 2 === 1);
    const allEven = step2 && sorted.every((w) => w % 2 === 0);
    if (allOdd || allEven) return sorted[0] + '-' + sorted[sorted.length - 1] + '周(' + (allOdd ? '单' : '双') + ')';
    const parts = [];
    let start = sorted[0], prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev + 1) prev = sorted[i];
      else { parts.push(start === prev ? String(start) : start + '-' + prev); start = prev = sorted[i]; }
    }
    parts.push(start === prev ? String(start) : start + '-' + prev);
    return parts.join(',') + '周';
  }

  function parseCourseText(text, periodTimes) {
    const periods = Array.isArray(periodTimes) && periodTimes.length ? periodTimes : DEFAULT_PERIOD_TIMES;
    const lines = String(text == null ? '' : text).split(/\r?\n/);
    const courses = [];
    const errors = [];
    const DAY_RE = /(?:周|星期|礼拜)([一二三四五六日天])/;
    const PERIOD_RE = /第?\s*(\d{1,2})(?:\s*[-–—~至到]\s*(\d{1,2}))?\s*节/;
    const TIME_RE = /(\d{1,2})[:：](\d{2})\s*[-–—~至到]\s*(\d{1,2})[:：](\d{2})/;
    const WEEKS_RE = /(?:第\s*)?((?:\d{1,2}\s*(?:[-–—~至到]\s*\d{1,2})?\s*(?:[,，、]\s*)?)+)\s*周(?:次)?\s*(?:[（(]\s*(单|双)\s*周?\s*[）)])?/;
    const PARITY_RE = /^[（(]?\s*(单|双)\s*周?\s*[）)]?$/;
    lines.forEach((line, idx) => {
      const raw = line.trim();
      if (!raw) return;
      let chunks;
      if (raw.includes('\t')) chunks = raw.split(/\t+/);
      else if (/\s/.test(raw)) chunks = raw.split(/\s+/);
      else if (/[,，;；]/.test(raw)) chunks = raw.split(/[,，;；]+/);
      else chunks = [raw];
      let day = null, dayFound = false;
      let startP = null, endP = null, startTime = null, endTime = null;
      let weeks = null, weeksMatched = false, parity = null;
      const leftovers = [];
      for (let chunk of chunks) {
        chunk = String(chunk || '').trim();
        if (!chunk) continue;
        if (!dayFound) {
          const m = DAY_RE.exec(chunk);
          if (m) {
            day = WEEKDAY[m[1]];
            dayFound = true;
            chunk = (chunk.slice(0, m.index) + ' ' + chunk.slice(m.index + m[0].length)).trim();
          }
        }
        if (startP == null) {
          const m = PERIOD_RE.exec(chunk);
          if (m) {
            startP = Number(m[1]);
            endP = m[2] != null ? Number(m[2]) : startP;
            if (endP < startP) { const tmp = startP; startP = endP; endP = tmp; }
            chunk = (chunk.slice(0, m.index) + ' ' + chunk.slice(m.index + m[0].length)).trim();
          }
        }
        if (startTime == null) {
          const m = TIME_RE.exec(chunk);
          if (m) {
            startTime = pad2(Number(m[1])) + ':' + m[2];
            endTime = pad2(Number(m[3])) + ':' + m[4];
            chunk = (chunk.slice(0, m.index) + ' ' + chunk.slice(m.index + m[0].length)).trim();
          }
        }
        if (weeks == null) {
          const wm = WEEKS_RE.exec(chunk);
          if (wm) {
            const res = parseWeeksText(wm[0]);
            if (res.weeks && res.weeks.length) weeks = res.weeks;
            weeksMatched = true;
            if (res.parity) parity = res.parity;
            chunk = (chunk.slice(0, wm.index) + ' ' + chunk.slice(wm.index + wm[0].length)).trim();
          } else if (/^(?:每周|全周|每周都|不限)$/.test(chunk)) {
            weeksMatched = true;
            chunk = '';
          } else if (PARITY_RE.test(chunk)) {
            const pm = /(单|双)/.exec(chunk);
            parity = pm && pm[1] === '双' ? 'even' : 'odd';
            weeksMatched = true;
            chunk = '';
          }
        }
        chunk = chunk.replace(/^[\s,，;；、:：]+|[\s,，;；、:：]+$/g, '').trim();
        if (chunk) leftovers.push(chunk);
      }
      const names = [];
      for (const l of leftovers) {
        const pm = PARITY_RE.exec(l);
        if (pm) { parity = pm[1] === '双' ? 'even' : 'odd'; weeksMatched = true; continue; }
        names.push(l);
      }
      if (!dayFound) return;
      if (weeks && parity) weeks = weeks.filter((w) => (parity === 'odd' ? w % 2 === 1 : w % 2 === 0));
      if (!weeks && weeksMatched && parity) {
        const arr = [];
        for (let w = 1; w <= 16; w++) if (parity === 'odd' ? w % 2 === 1 : w % 2 === 0) arr.push(w);
        weeks = arr;
      }
      let start = startTime, end = endTime, finalStartP = null, finalEndP = null;
      if (!start && startP != null) {
        if (startP < 1 || endP < 1 || startP > periods.length || endP > periods.length) { errors.push(idx + 1); return; }
        const sp = periods[startP - 1], ep = periods[endP - 1];
        if (!sp || !ep || !sp.start || !ep.end) { errors.push(idx + 1); return; }
        start = sp.start; end = ep.end;
        finalStartP = startP; finalEndP = endP;
      }
      if (!start || !end) { errors.push(idx + 1); return; }
      const name = names.shift();
      if (!name) { errors.push(idx + 1); return; }
      const room = names.shift() || '';
      const teacher = names.join(' ').trim();
      courses.push({
        name, day, start, end,
        periodStart: finalStartP, periodEnd: finalEndP,
        weeks: weeks && weeks.length ? weeks : null,
        weeksText: weeks && weeks.length ? formatWeeks(weeks) : '每周',
        room, teacher
      });
    });
    return { courses, errors };
  }

  /* ------------------------------------------------------------
   * .ics 课程事件解析（支持每周重复的 VEVENT）
   * 单次事件按“第 1 周”处理；不支持 FREQ 不是 WEEKLY 的重复规则
   * ------------------------------------------------------------ */
  function parseICSDate(v) {
    const s = String(v || '').trim();
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/.exec(s);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (!m[4]) return { ts: new Date(y, mo - 1, d).getTime(), allDay: true };
    const h = Number(m[4]), mi = Number(m[5]), se = m[6] ? Number(m[6]) : 0;
    const ts = m[7] ? Date.UTC(y, mo - 1, d, h, mi, se) : new Date(y, mo - 1, d, h, mi, se).getTime();
    return { ts, allDay: false };
  }
  function unescapeICS(v) {
    return String(v == null ? '' : v)
      .replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
  }
  function parseICSCourses(text) {
    const src = String(text == null ? '' : text)
      .replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
    const blocks = src.split(/BEGIN:VEVENT/i).slice(1).map((s) => s.split(/END:VEVENT/i)[0]);
    const courses = [];
    const errors = [];
    const DAY_MAP = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
    blocks.forEach((block, idx) => {
      const props = {};
      for (const line of block.split('\n')) {
        const lineTrim = line.trim();
        if (!lineTrim) continue;
        const ci = lineTrim.indexOf(':');
        if (ci < 0) continue;
        const left = lineTrim.slice(0, ci);
        const value = lineTrim.slice(ci + 1);
        const name = left.split(';')[0].toUpperCase();
        if (!props[name]) props[name] = [];
        props[name].push(value);
      }
      const first = (k) => (props[k] && props[k][0] != null ? props[k][0] : null);
      const summary = first('SUMMARY');
      const dtstartRaw = first('DTSTART');
      const dtendRaw = first('DTEND');
      if (!summary || !dtstartRaw || !dtendRaw) { errors.push(idx + 1); return; }
      const start = parseICSDate(dtstartRaw);
      const end = parseICSDate(dtendRaw);
      if (!start || !end || start.allDay || end.allDay || end.ts <= start.ts) { errors.push(idx + 1); return; }
      const startDate = new Date(start.ts);
      const endDate = new Date(end.ts);
      const startStr = pad2(startDate.getHours()) + ':' + pad2(startDate.getMinutes());
      const endStr = pad2(endDate.getHours()) + ':' + pad2(endDate.getMinutes());
      const anchor = startOfDay(start.ts);
      const name = unescapeICS(summary).trim();
      const room = first('LOCATION') ? unescapeICS(first('LOCATION')).trim() : '';
      const desc = first('DESCRIPTION') ? unescapeICS(first('DESCRIPTION')) : '';
      let teacher = '';
      const tm = desc.match(/(?:任课教师|教师|老师)\s*[:：]\s*([^\n;；,，]+)/);
      if (tm) teacher = tm[1].trim();
      const rrule = first('RRULE');
      let days = [startDate.getDay()];
      let weeks = null;
      let weekCount = null;
      let interval = 1;
      let hasRule = false;
      if (rrule) {
        hasRule = true;
        const parts = {};
        for (const seg of rrule.split(';')) {
          const eq = seg.indexOf('=');
          if (eq > 0) parts[seg.slice(0, eq).toUpperCase()] = seg.slice(eq + 1);
        }
        if (parts.FREQ && parts.FREQ.toUpperCase() !== 'WEEKLY') { errors.push(idx + 1); return; }
        if (parts.INTERVAL) interval = Math.max(1, parseInt(parts.INTERVAL, 10) || 1);
        if (parts.BYDAY) {
          const parsed = [];
          for (const token of parts.BYDAY.split(',')) {
            const mm = token.trim().slice(-2).toUpperCase();
            if (DAY_MAP[mm] != null) parsed.push(DAY_MAP[mm]);
          }
          if (parsed.length) days = Array.from(new Set(parsed));
        }
        if (parts.COUNT) {
          const count = parseInt(parts.COUNT, 10);
          if (Number.isFinite(count) && count > 0) weekCount = Math.max(1, Math.ceil(count / days.length));
        }
        if (parts.UNTIL) {
          const u = parseICSDate(parts.UNTIL);
          if (u) {
            const wk = Math.floor((startOfDay(u.ts) - anchor) / (7 * DAY)) + 1;
            if (wk >= 1) weekCount = wk;
          }
        }
        if (weekCount != null) {
          weeks = [];
          for (let w = 1; w <= weekCount; w += interval) weeks.push(w);
          if (!weeks.length) weeks = [1];
        } else if (interval > 1) {
          weeks = [];
          for (let w = 1; w <= 60; w += interval) weeks.push(w);
        }
      } else {
        weeks = [1];
      }
      // EXDATE：单星期重复事件时精确排除对应周
      const exList = [];
      for (const val of (props.EXDATE || [])) {
        for (const part of String(val).split(',')) {
          const ex = parseICSDate(part);
          if (ex) exList.push(ex.ts);
        }
      }
      if (weeks && exList.length && days.length === 1) {
        for (const exTs of exList) {
          const wk = Math.floor((startOfDay(exTs) - anchor) / (7 * DAY)) + 1;
          weeks = weeks.filter((w) => w !== wk);
        }
        if (!weeks.length) { errors.push(idx + 1); return; }
      }
      if (!name) { errors.push(idx + 1); return; }
      for (const day of days) {
        courses.push({
          name, day, start: startStr, end: endStr,
          periodStart: null, periodEnd: null,
          weeks: weeks && weeks.length ? weeks.slice() : null,
          weeksText: weeks && weeks.length ? formatWeeks(weeks) : '每周',
          room, teacher,
          termStart: anchor,
          source: hasRule ? 'ics-rrule' : 'ics-single'
        });
      }
    });
    return { courses, errors };
  }

  return {
    DEFAULT_SETTINGS,
    DEFAULT_PERIOD_TIMES,
    plan,
    parseQuickAdd,
    parseCourseText,
    parseWeeksText,
    parseICSCourses,
    formatWeeks,
    weekNumberFor,
    buildICS,
    formatDuration,
    _internals: { hmToMs, mergeIntervals, subtractInterval, startOfDay, takeDuration }
  };
});
