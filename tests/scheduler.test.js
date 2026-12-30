const S = require(require('path').join(__dirname, '..', 'scheduler.js'));

const DAY = 86400000;
const MIN = 60000;
function D(y, m, d, h, mi) { return new Date(y, m - 1, d, h || 0, mi || 0).getTime(); }
function settings(over) { return Object.assign({ dayStart: '08:00', dayEnd: '18:00', breakMin: 10, minChunkMin: 30, horizonDays: 5, includeWeekends: true }, over || {}); }
function task(over) { return Object.assign({ id: 't1', title: '任务', minutes: 60, deadline: null, earliest: null, priority: 2, splittable: true, fixedStart: null, doneMinutes: 0, status: 'open', notes: '', createdAt: 1 }, over || {}); }
function hm(ts) { const d = new Date(ts); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
function fmt(blocks) { return blocks.map(b => hm(b.start) + '-' + hm(b.end) + (b.taskId ? ' ' + b.taskId : '')).join(', '); }
let failed = 0;
function ok(cond, msg) { if (cond) console.log('  ✓ ' + msg); else { failed++; console.log('  ✗ ' + msg); } }
function eq(actual, expected, msg) { ok(actual === expected, msg + ' => ' + actual + (actual === expected ? '' : ' (expected ' + expected + ')')); }
function section(name) { console.log('\n' + name); }

// ---- Test 1: basic + stability ----
section('T1 基础排程与稳定性');
{
  const now = D(2026, 12, 28, 10, 0);
  const a = task({ id: 'A', minutes: 60, createdAt: 1 });
  const r1 = S.plan({ settings: settings(), tasks: [a], fixed: [], blocks: [] }, now);
  eq(fmt(r1.blocks), '10:00-11:00 A', '任务 A 从 10:00 开始');
  const b = task({ id: 'B', minutes: 30, createdAt: 2 });
  const r2 = S.plan({ settings: settings(), tasks: [a, b], fixed: [], blocks: r1.blocks }, now);
  eq(fmt(r2.blocks), '10:00-11:00 A, 11:10-11:40 B', '新增 B 后 A 不动，B 接在间隔后');
  ok(r2.blocks[0].id === r1.blocks[0].id, 'A 的旧时段 id 保留');
}

// ---- Test 2: urgent insertion evicts ----
section('T2 紧急任务插队');
{
  const now = D(2026, 12, 28, 10, 0);
  // 10:00-11:00 被固定日程占用，A 原本排在 11:00-12:00（属于未来，不是进行中）
  const fixed = [{ id: 'f1', title: '占用', days: [1], start: '10:00', end: '11:00' }];
  const a = task({ id: 'A', minutes: 60, createdAt: 1 });
  const r1 = S.plan({ settings: settings(), tasks: [a], fixed, blocks: [] }, now);
  eq(fmt(r1.blocks), '11:00-12:00 A', 'A 原本排在 11:00');
  const b = task({ id: 'B', minutes: 60, priority: 3, deadline: D(2026, 12, 28, 12, 0), createdAt: 2 });
  const r2 = S.plan({ settings: settings(), tasks: [a, b], fixed, blocks: r1.blocks }, now);
  eq(fmt(r2.blocks), '11:00-12:00 B, 12:10-13:10 A', '高优先且快到期的 B 抢到 11:00，未来的 A 顺延');
  eq(r2.conflicts.B, undefined, 'B 无冲突');
}

// ---- Test 3: splittable around fixed event ----
section('T3 可拆分任务绕开固定日程');
{
  const now = D(2026, 12, 28, 9, 0);
  const fixed = [{ id: 'f1', title: '会议', days: [1], start: '09:30', end: '10:30' }]; // 周一
  const t = task({ id: 'A', minutes: 90, deadline: D(2026, 12, 28, 12, 0) });
  const r = S.plan({ settings: settings(), tasks: [t], fixed, blocks: [] }, now);
  eq(fmt(r.blocks), '10:30-12:00 A', '能整块安排时优先整块（10:30-12:00），不硬塞零碎时段');
  ok(r.blocks.every(b => b.end <= D(2026, 12, 28, 12, 0)), '截止前完成');
}

// ---- Test 3b: whole-first avoids tiny tail ----
section('T3b 避免 115 分钟 + 5 分钟碎片');
{
  const now = D(2026, 12, 29, 10, 0); // 周二
  const fixed = [{ id: 'lunch', title: '午休', days: [2], start: '12:00', end: '13:00' }];
  const call = task({ id: 'B', minutes: 30, deadline: D(2026, 12, 29, 21, 0), createdAt: 1 });
  const report = task({ id: 'A', minutes: 120, priority: 3, deadline: D(2026, 12, 30, 18, 0), createdAt: 2 });
  const r = S.plan({ settings: settings({ dayEnd: '23:00' }), tasks: [call, report], fixed, blocks: [] }, now);
  eq(fmt(r.blocks), '10:00-10:30 B, 13:00-15:00 A', 'A 整块放到 13:00-15:00，而不是 80 分钟 + 40 分钟碎片');
  eq(r.conflicts.A, undefined, 'A 无冲突');
}

// ---- Test 4: non-splittable conflict ----
section('T4 不可拆分任务排不下');
{
  const now = D(2026, 12, 28, 8, 0);
  const fixed = [
    { id: 'f1', title: '早会', days: [1], start: '09:00', end: '10:00' },
    { id: 'f2', title: '讨论', days: [1], start: '10:30', end: '11:00' }
  ];
  const t = task({ id: 'A', minutes: 90, splittable: false, deadline: D(2026, 12, 28, 12, 0) });
  const r = S.plan({ settings: settings({ dayEnd: '12:00' }), tasks: [t], fixed, blocks: [] }, now);
  eq(fmt(r.blocks), '', '没有 90 分钟整段，不安排');
  eq(r.conflicts.A && r.conflicts.A.shortfallMin, 90, '冲突提示还差 90 分钟');
  const t2 = task({ id: 'A', minutes: 50, splittable: false, deadline: D(2026, 12, 28, 12, 0) });
  const r2 = S.plan({ settings: settings({ dayEnd: '12:00' }), tasks: [t2], fixed, blocks: [] }, now);
  eq(fmt(r2.blocks), '08:00-08:50 A', '改成 50 分钟后排入 08:00');
}

// ---- Test 5: deadline too tight ----
section('T5 截止前来不及');
{
  const now = D(2026, 12, 28, 10, 0);
  const t = task({ id: 'A', minutes: 180, deadline: D(2026, 12, 28, 11, 0) });
  const r = S.plan({ settings: settings(), tasks: [t], fixed: [], blocks: [] }, now);
  eq(fmt(r.blocks), '10:00-11:00 A', '只排入截止前的 60 分钟');
  eq(r.conflicts.A && r.conflicts.A.shortfallMin, 120, '还差 120 分钟');
  ok(r.blocks.every(b => b.end <= D(2026, 12, 28, 11, 0)), '没有超过截止时间');
}

// ---- Test 6: done & partial ----
section('T6 完成状态与部分完成');
{
  const now = D(2026, 12, 28, 10, 0);
  const done = task({ id: 'A', status: 'done', doneMinutes: 60 });
  const r = S.plan({ settings: settings(), tasks: [done], fixed: [], blocks: [] }, now);
  eq(fmt(r.blocks), '', '已完成任务不排');
  const partial = task({ id: 'B', minutes: 120, doneMinutes: 60, createdAt: 2 });
  const r2 = S.plan({ settings: settings(), tasks: [partial], fixed: [], blocks: [] }, now);
  eq(fmt(r2.blocks), '10:00-11:00 B', '只排剩余 60 分钟');
}

// ---- Test 7: in-progress pin ----
section('T7 正在进行的时段保持不动');
{
  const now = D(2026, 12, 28, 10, 30);
  const t = task({ id: 'A', minutes: 60 });
  const oldBlocks = [{ id: 'old1', taskId: 'A', start: D(2026, 12, 28, 10, 0), end: D(2026, 12, 28, 11, 0) }];
  const r = S.plan({ settings: settings(), tasks: [t], fixed: [], blocks: oldBlocks }, now);
  eq(fmt(r.blocks), '10:00-11:00 A, 11:10-11:40 A', '进行中的 A 不动，剩余 30 分钟排到后面');
  ok(r.blocks[0].id === 'old1', '进行中时段 id 不变');
}

// ---- Test 8: locked task ----
section('T8 固定时间任务');
{
  const now = D(2026, 12, 28, 9, 0);
  const locked = task({ id: 'L', minutes: 60, fixedStart: D(2026, 12, 28, 10, 0), createdAt: 1 });
  const other = task({ id: 'A', minutes: 60, createdAt: 2 });
  const r = S.plan({ settings: settings(), tasks: [locked, other], fixed: [], blocks: [] }, now);
  eq(fmt(r.blocks), '09:00-10:00 A, 10:00-11:00 L', '普通任务避开固定时间 10:00');
  ok(r.blocks.find(b => b.taskId === 'L').start === D(2026, 12, 28, 10, 0), '固定任务不被移动');
  const fixedOverlap = [{ id: 'f1', title: '撞车', days: [1], start: '09:00', end: '10:00' }];
  const locked2 = task({ id: 'L', minutes: 60, fixedStart: D(2026, 12, 28, 9, 30), createdAt: 1 });
  const r2 = S.plan({ settings: settings(), tasks: [locked2, other], fixed: fixedOverlap, blocks: [] }, now);
  ok(r2.conflicts.L && r2.conflicts.L.type === 'overlap', '固定任务与固定日程重叠时提示');
  ok(r2.blocks.some(b => b.taskId === 'L' && b.start === D(2026, 12, 28, 9, 30)), '即使重叠，固定任务仍保持原位');
}

// ---- Test 9: weekend skip ----
section('T9 跳过周末');
{
  const now = D(2026, 1, 2, 17, 0); // 2026-01-02 周五
  const t = task({ id: 'A', minutes: 120 });
  const r = S.plan({ settings: settings({ includeWeekends: false, horizonDays: 4 }), tasks: [t], fixed: [], blocks: [] }, now);
  eq(fmt(r.blocks), '08:00-10:00 A', '周五晚放不下整段，整块排到周一 08:00');
  eq(new Date(r.blocks[0].start).getDay(), 1, '落在周一');
}

// ---- Test 10: priority ordering no deadlines ----
section('T10 无截止时间按优先级');
{
  const now = D(2026, 12, 28, 8, 0);
  const low = task({ id: 'L', minutes: 60, priority: 1, createdAt: 1 });
  const high = task({ id: 'H', minutes: 60, priority: 3, createdAt: 2 });
  const r = S.plan({ settings: settings(), tasks: [low, high], fixed: [], blocks: [] }, now);
  eq(fmt(r.blocks), '08:00-09:00 H, 09:10-10:10 L', '高优先级 H 先排');
}

// ---- Test 11: splitting tail / minChunk ----
section('T11 碎片时段');
{
  const now = D(2026, 12, 28, 8, 0);
  const fixed = [
    { id: 'f1', title: '忙1', days: [1], start: '09:00', end: '10:20' },
    { id: 'f2', title: '忙2', days: [1], start: '10:40', end: '18:00' }
  ];
  const t = task({ id: 'A', minutes: 70 });
  t.deadline = D(2026, 12, 28, 18, 0);
  const r = S.plan({ settings: settings(), tasks: [t], fixed, blocks: [] }, now);
  eq(fmt(r.blocks), '08:00-09:00 A, 10:20-10:30 A', '先填满 08:00-09:00，剩余 10 分钟放到 10:20');
}

// ---- Test 12: earliest start ----
section('T12 最早开始');
{
  const now = D(2026, 12, 28, 8, 0);
  const t = task({ id: 'A', minutes: 60, earliest: D(2026, 12, 28, 14, 0) });
  const r = S.plan({ settings: settings(), tasks: [t], fixed: [], blocks: [] }, now);
  eq(fmt(r.blocks), '14:00-15:00 A', '不早于最早开始时间');
}

// ---- Test 13: overnight window ----
section('T13 跨夜时段');
{
  const now = D(2026, 12, 28, 22, 0);
  const t = task({ id: 'A', minutes: 120 });
  const r = S.plan({ settings: settings({ dayStart: '22:00', dayEnd: '02:00', horizonDays: 2 }), tasks: [t], fixed: [], blocks: [] }, now);
  const b = r.blocks[0];
  ok(b && hm(b.start) === '22:00' && hm(b.end) === '00:00', '22:00-02:00 窗口跨到次日: ' + fmt(r.blocks));
  eq(fmt(r.blocks), '22:00-00:00 A', '两小时任务排满跨夜窗口');
}

// ---- Parser tests ----
section('P1 一句话解析');
{
  const now = D(2026, 12, 28, 10, 14); // 周日
  const cases = [
    { text: '写周报 2小时 周五18点前 重要', title: '写周报', minutes: 120, priority: 3, deadline: D(2027, 1, 1, 18, 0) },
    { text: '明天下午3点前交报告 90分钟', title: '交报告', minutes: 90, priority: 2, deadline: D(2026, 12, 29, 15, 0) },
    { text: '半个小时 买菜', title: '买菜', minutes: 30, priority: 2, deadline: null },
    { text: '一个半小时 写代码', title: '写代码', minutes: 90, priority: 2, deadline: null },
    { text: '1小时30分钟 阅读', title: '阅读', minutes: 90, priority: 2, deadline: null },
    { text: '下周三 10:00 开会 1小时', title: '开会', minutes: 60, priority: 2, deadline: D(2027, 1, 6, 10, 0) },
    { text: '周五前搞定 2h', title: '搞定', minutes: 120, priority: 2, deadline: D(2027, 1, 1, 23, 59) },
    { text: '今天 18:30前 健身 45分钟', title: '健身', minutes: 45, priority: 2, deadline: D(2026, 12, 28, 18, 30) },
    { text: '不紧急 整理桌面 20分钟', title: '整理桌面', minutes: 20, priority: 1, deadline: null },
    { text: '重要 写PPT 2小时', title: '写PPT', minutes: 120, priority: 3, deadline: null },
    { text: '开会 1小时 明天9点', title: '开会', minutes: 60, priority: 2, deadline: D(2026, 12, 29, 9, 0) },
    { text: '后天 上午10点 体检', title: '体检', minutes: 30, priority: 2, deadline: D(2026, 12, 30, 10, 0) },
    { text: '明天下午三点前交报告 90分钟', title: '交报告', minutes: 90, priority: 2, deadline: D(2026, 12, 29, 15, 0) },
    { text: '今晚八点半 写总结', title: '写总结', minutes: 30, priority: 2, deadline: D(2026, 12, 28, 20, 30) }
  ];
  for (const c of cases) {
    const p = S.parseQuickAdd(c.text, now);
    const pass = p.title === c.title && p.minutes === c.minutes && p.priority === c.priority && p.deadline === c.deadline;
    ok(pass, c.text + ' => ' + p.title + ' / ' + p.minutes + ' / p' + p.priority + ' / ' + (p.deadline == null ? 'null' : new Date(p.deadline).toString()));
  }
}

section('P2 其他解析');
{
  const now = D(2026, 12, 28, 22, 0);
  let p = S.parseQuickAdd('1小时 写代码', now);
  eq(p.title, '写代码', '标题正确');
  p = S.parseQuickAdd('明早 8点前 交材料', now);
  ok(p.deadline && new Date(p.deadline).getDate() === 29 && new Date(p.deadline).getHours() === 8, '“明早”不支持的组合不强求: ' + (p.deadline && new Date(p.deadline).toString()));
  p = S.parseQuickAdd('12/31 前 完成总结 150分钟', now);
  eq(new Date(p.deadline).getMonth(), 11, '12/31 解析为 12 月');
  eq(new Date(p.deadline).getDate(), 31, '12/31 日期正确');
  p = S.parseQuickAdd('仅文字标题', now);
  eq(p.minutes, 30, '未写时长默认 30 分钟');
  eq(p.title, '仅文字标题', '无其他信息时标题保留');
  p = S.parseQuickAdd('周五 18:30 前 交作业', D(2027, 1, 1, 10, 0));
  ok(p.deadline === D(2027, 1, 1, 18, 30), '当天周五视为今天截止: ' + new Date(p.deadline).toString());
  p = S.parseQuickAdd('今天有一点忙 整理桌面', now);
  eq(p.title, '有一点忙 整理桌面', '“有一点”不会被误判为凌晨 1 点');
}

section('ICS');
{
  const now = D(2026, 12, 28, 10, 0);
  const t = task({ id: 'A', title: '写周报, 第一版; 重要', notes: '第一行\n第二行' });
  const r = S.plan({ settings: settings(), tasks: [t], fixed: [], blocks: [] }, now);
  const ics = S.buildICS(r.blocks, [t], now);
  const expectedStart = new Date(r.blocks[0].start).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  ok(ics.includes('BEGIN:VEVENT') && ics.includes('DTSTART:' + expectedStart), 'ICS 含正确 UTC 时间: ' + ics.split('\r\n').find(l => l.startsWith('DTSTART')));
  ok(ics.includes('SUMMARY:写周报\\, 第一版\\; 重要'), 'ICS 转义标题');
}

// ---- 课程表：周次解析 ----
section('C1 周次解析');
{
  let w = S.parseWeeksText('1-16周');
  ok(w.matched && w.weeks.length === 16 && w.weeks[0] === 1 && w.weeks[15] === 16, '1-16周 → 1..16');
  w = S.parseWeeksText('1-16周(单)');
  ok(w.weeks.length === 8 && w.weeks.every(x => x % 2 === 1) && w.parity === 'odd', '1-16周(单) → 奇数周');
  w = S.parseWeeksText('第1-16周（双）');
  ok(w.weeks.length === 8 && w.weeks.every(x => x % 2 === 0), '第1-16周（双） → 偶数周');
  w = S.parseWeeksText('1-8,10-16周');
  ok(w.weeks.length === 15 && !w.weeks.includes(9), '1-8,10-16周 跳过第 9 周');
  w = S.parseWeeksText('单周');
  ok(w.matched && w.weeks.length === 8 && w.weeks[0] === 1, '单独的“单周”→ 1-15 奇数周');
  w = S.parseWeeksText('每周');
  ok(w.matched && w.weeks === null, '“每周”→ 不限制周次');
  eq(S.formatWeeks([1, 2, 3, 4]), '1-4周', '周次格式化连续区间');
  eq(S.formatWeeks([1, 3, 5, 7]), '1-7周(单)', '周次格式化单周');
  eq(S.formatWeeks([1, 2, 3, 4, 6, 7]), '1-4,6-7周', '周次格式化多段');
  eq(S.formatWeeks(null), '每周', 'null 周次显示每周');
}

// ---- 课程表：文字解析 ----
section('C2 课程表文字解析');
{
  const periods = S.DEFAULT_PERIOD_TIMES;
  let r = S.parseCourseText('高等数学 周一 1-2节 1-16周 教A101 张老师', periods);
  let c = r.courses[0];
  ok(r.courses.length === 1 && r.errors.length === 0, '解析一节课程');
  eq(c.name, '高等数学', '课程名');
  eq(c.day, 1, '周一');
  eq(c.start, '08:00', '第 1 节开始');
  eq(c.end, '09:40', '第 2 节结束');
  eq(c.periodStart, 1, 'periodStart=1');
  eq(c.periodEnd, 2, 'periodEnd=2');
  ok(c.weeks.length === 16 && c.weeksText === '1-16周', '周次 1-16');
  eq(c.room, '教A101', '地点');
  eq(c.teacher, '张老师', '老师');

  r = S.parseCourseText('大学英语 周三 3-4节 1-16周(双) 外语楼203', periods);
  c = r.courses[0];
  eq(c.day, 3, '周三');
  eq(c.start, '10:00', '第 3 节开始 10:00');
  eq(c.end, '11:40', '第 4 节结束 11:40');
  ok(c.weeks.length === 8 && c.weeks[0] === 2 && c.weeksText.includes('双'), '双周限制');

  r = S.parseCourseText('线性代数 周二 8:00-9:40 1-16周 A101', periods);
  c = r.courses[0];
  ok(c.start === '08:00' && c.end === '09:40' && c.periodStart === null, '显式时间优先，不依赖节次');

  r = S.parseCourseText('周一 1-2节 高等数学 1-16周 教A101', periods);
  eq(r.courses[0] && r.courses[0].name, '高等数学', '星期在前时也能取到课程名');

  r = S.parseCourseText('数据结构 周一1-2节 1-16周', periods);
  c = r.courses[0];
  ok(c && c.name === '数据结构' && c.periodStart === 1 && c.periodEnd === 2, '无空格粘连也能解析');

  r = S.parseCourseText('每周 读书会 周四 7-8节 图书馆', periods);
  c = r.courses[0];
  ok(c && c.weeks === null && c.weeksText === '每周' && c.name === '读书会', '每周课程');

  r = S.parseCourseText('课程名称 星期 节次 周次 地点 教师\n\n高等数学 周一 1-2节 1-16周 教A101 张老师', periods);
  ok(r.courses.length === 1 && r.errors.length === 0, '表头行被忽略');

  r = S.parseCourseText('高等数学 周一 1-2节 1-16周\n坏行 周一 99-100节 1-16周', periods);
  ok(r.courses.length === 1 && r.errors.length === 1 && r.errors[0] === 2, '节次越界的行记为错误');

  r = S.parseCourseText('高等数学\t周一\t1-2节\t1-16周\t教A101\t张老师', periods);
  ok(r.courses.length === 1 && r.courses[0].room === '教A101', 'Tab 分隔（Excel 复制）');

  const custom = periods.map(p => Object.assign({}, p));
  custom[0] = { start: '08:10', end: '08:55' };
  r = S.parseCourseText('早课 周一 1节 1-4周', custom);
  ok(r.courses[0].start === '08:10' && r.courses[0].end === '08:55', '使用自定义节次时间');
}

// ---- 课程表：排程占用与周次 ----
section('C3 课程占用与周次过滤');
{
  const now = D(2026, 12, 28, 8, 0); // 周一
  const termStart = D(2026, 12, 28, 0, 0);
  const courseBase = { id: 'c1', title: '高等数学', days: [1], start: '09:00', end: '10:00', kind: 'course' };
  const t = task({ id: 'A', minutes: 120 });
  let r = S.plan({
    settings: settings(),
    tasks: [t],
    fixed: [Object.assign({}, courseBase, { weeks: [1], termStart })],
    blocks: []
  }, now);
  eq(fmt(r.blocks), '10:00-12:00 A', '第 1 周课程挡住 09:00-10:00，任务整块排后');
  r = S.plan({
    settings: settings(),
    tasks: [t],
    fixed: [Object.assign({}, courseBase, { weeks: [2], termStart })],
    blocks: []
  }, now);
  eq(fmt(r.blocks), '08:00-10:00 A', '第 2 周课程当前不生效，任务可从 08:00 开始');
  r = S.plan({
    settings: settings(),
    tasks: [t],
    fixed: [Object.assign({}, courseBase, { weeks: [1], termStart: null })],
    blocks: []
  }, now);
  eq(fmt(r.blocks), '10:00-12:00 A', '没有 termStart 时周次限制不生效，仍按每周占用');
  r = S.plan({
    settings: settings({ dayStart: '09:00', dayEnd: '12:00' }),
    tasks: [task({ id: 'B', minutes: 60, splittable: false, deadline: D(2026, 12, 28, 12, 0) })],
    fixed: [
      Object.assign({}, courseBase, { start: '09:00', end: '09:30', weeks: [1], termStart }),
      { id: 'f2', title: '例会', days: [1], start: '10:00', end: '10:30' },
      { id: 'f3', title: '讨论', days: [1], start: '11:00', end: '11:30' }
    ],
    blocks: []
  }, now);
  ok(r.conflicts.B && r.conflicts.B.shortfallMin === 60, '课程切碎可用时间，整段任务排不下会提示');
}

section('C4 ICS 课程导入');
{
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'SUMMARY:高等数学',
    'DTSTART;TZID=Asia/Shanghai:20260907T080000',
    'DTEND;TZID=Asia/Shanghai:20260907T094000',
    'RRULE:FREQ=WEEKLY;COUNT=16',
    'LOCATION:教A101',
    'DESCRIPTION:任课教师: 张老师',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY:大学英语',
    'DTSTART;TZID=Asia/Shanghai:20260909T100000',
    'DTEND;TZID=Asia/Shanghai:20260909T114000',
    'RRULE:FREQ=WEEKLY;BYDAY=WE,FR;UNTIL=20261231T000000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'SUMMARY:全天活动',
    'DTSTART;VALUE=DATE:20260910',
    'DTEND;VALUE=DATE:20260911',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
  const r = S.parseICSCourses(ics);
  const math = r.courses.find(c => c.name === '高等数学');
  ok(!!math, '解析每周重复课程');
  eq(math.day, 1, '2026-09-07 是周一');
  eq(math.start, '08:00', '开始时间');
  eq(math.end, '09:40', '结束时间');
  ok(math.weeks.length === 16 && math.weeks[15] === 16, 'COUNT=16 → 16 周');
  eq(math.room, '教A101', '地点');
  eq(math.teacher, '张老师', '从 DESCRIPTION 提取老师');
  eq(math.termStart, D(2026, 9, 7, 0, 0), 'termStart=首个事件日期');
  const engs = r.courses.filter(c => c.name === '大学英语');
  ok(engs.length === 2 && engs.some(c => c.day === 3) && engs.some(c => c.day === 5), 'BYDAY=WE,FR 拆成两节');
  ok(engs[0].weeks.length === 17 && engs[0].weeks[16] === 17, 'UNTIL=2026-12-31 → 17 周');
  eq(r.errors.length, 1, '全天事件跳过并记为错误');

  const single = S.parseICSCourses([
    'BEGIN:VEVENT', 'SUMMARY:讲座', 'DTSTART:20260910T140000', 'DTEND:20260910T160000', 'END:VEVENT'
  ].join('\n'));
  ok(single.courses.length === 1 && single.courses[0].weeks.length === 1 && single.courses[0].termStart === D(2026, 9, 10, 0, 0), '单次事件按第 1 周处理');

  const withEx = S.parseICSCourses([
    'BEGIN:VEVENT', 'SUMMARY:实验课', 'DTSTART:20260908T080000', 'DTEND:20260908T094000',
    'RRULE:FREQ=WEEKLY;COUNT=4', 'EXDATE:20260915T080000', 'END:VEVENT'
  ].join('\n'));
  ok(withEx.courses.length === 1 && JSON.stringify(withEx.courses[0].weeks) === '[1,3,4]', 'EXDATE 排除对应周');
}

console.log(failed === 0 ? '\n全部通过' : '\n有 ' + failed + ' 项失败');
process.exit(failed === 0 ? 0 : 1);
