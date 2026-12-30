/* 新交互的 jsdom 测试：预览、待办/已完成切换、搜索、懒加载、提示条撤销 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const APP = path.resolve(__dirname, '..') + path.sep;

let failed = 0;
function ok(cond, msg) { if (cond) console.log('  ✓ ' + msg); else { failed++; console.log('  ✗ ' + msg); } }
function tick(ms) { return new Promise((r) => setTimeout(r, ms || 20)); }

(async () => {
  const html = fs.readFileSync(APP + 'index.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
  const dom = new JSDOM(html, { url: 'http://localhost:8765/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  const errors = [];
  window.addEventListener('error', (e) => errors.push(String(e.error || e.message)));
  window.confirm = () => true;
  window.alert = () => {};

  const now = Date.now();
  const today0 = new Date(now); today0.setHours(0, 0, 0, 0);
  const at = (offset, h, m) => { const d = new Date(today0); d.setDate(d.getDate() + offset); d.setHours(h, m || 0, 0, 0); return d.getTime(); };
  const open = Array.from({ length: 3 }, (_, i) => ({
    id: 'o' + i, title: '待办任务 ' + i, minutes: 30, deadline: at(i, 18, 0), earliest: null,
    priority: 2, splittable: true, fixedStart: null, doneMinutes: 0, status: 'open', notes: '', createdAt: now - 5000 + i
  }));
  const done = Array.from({ length: 35 }, (_, i) => ({
    id: 'd' + i, title: '已完成任务 ' + i, minutes: 30, deadline: null, earliest: null,
    priority: 2, splittable: true, fixedStart: null, doneMinutes: 30, status: 'done', notes: '',
    createdAt: now - 86400000 - i, completedAt: now - i * 3600000
  }));
  const seed = {
    version: 2,
    settings: { dayStart: '08:00', dayEnd: '23:00', breakMin: 10, minChunkMin: 30, horizonDays: 14, includeWeekends: true },
    fixed: [], tasks: [...open, ...done], blocks: [], createdAt: now
  };
  window.eval(fs.readFileSync(APP + 'scheduler.js', 'utf8'));
  window.localStorage.setItem('autoplan.v2', JSON.stringify(seed));
  window.eval(fs.readFileSync(APP + 'app.js', 'utf8'));
  await tick(80);

  console.log('\nI1 任务页结构');
  document.querySelector('[data-tab="tasks"]').click();
  await tick(30);
  ok(document.querySelectorAll('.task-tabs .task-tab').length === 2, '有待办 / 已完成切换');
  ok(document.querySelector('.task-tabs').textContent.includes('待办') && document.querySelector('.task-tabs').textContent.includes('35'), 'tab 显示已完成数量');
  ok(!!document.querySelector('#taskSearch'), '有搜索框');
  ok(document.querySelectorAll('#view-tasks .task-card').length === 3, '默认只显示待办');

  console.log('\nI2 一句话预览（含中文时间）');
  const input = document.querySelector('#quickInput');
  input.value = '明天下午三点前交报告 90分钟 重要';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  await tick(20);
  const preview = document.querySelector('#quickPreview');
  ok(preview.classList.contains('show'), '输入后显示预览');
  ok(preview.textContent.includes('交报告') && preview.textContent.includes('1小时30分钟'), '预览标题与时长');
  ok(preview.textContent.includes('15:00') && preview.textContent.includes('高优先'), '预览截止时间与优先级');

  console.log('\nI3 添加后的提示条撤销');
  document.querySelector('#quickForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(80);
  let stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.tasks.length === 39, '任务已添加');
  ok(!!document.querySelector('#toast .toast-action'), '提示条有撤销按钮');
  document.querySelector('#toast .toast-action').click();
  await tick(50);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.tasks.length === 38, '点撤销后回到 38 条');

  console.log('\nI4 已完成列表懒加载');
  document.querySelector('[data-action="task-mode"][data-mode="done"]').click();
  await tick(30);
  ok(document.querySelectorAll('#view-tasks .task-card').length === 30, '默认显示 30 条已完成');
  ok(!!document.querySelector('.load-more'), '有“显示更多”按钮');
  ok(document.querySelectorAll('.done-day').length >= 1, '已完成按日期分组');
  document.querySelector('.load-more').click();
  await tick(20);
  ok(document.querySelectorAll('#view-tasks .task-card').length === 35, '加载后显示全部 35 条');
  ok(!document.querySelector('.load-more'), '全部加载后隐藏“显示更多”');

  console.log('\nI5 搜索已完成');
  const search = document.querySelector('#taskSearch');
  search.value = '已完成任务 34';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  await tick(20);
  ok(document.querySelectorAll('#view-tasks .task-card').length === 1, '搜索只剩 1 条');
  ok(document.querySelector('.list-meta') && document.querySelector('.list-meta').textContent.includes('1'), '显示搜索结果数');

  console.log('\nI6 切回待办');
  search.value = '';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  await tick(20);
  document.querySelector('[data-action="task-mode"][data-mode="open"]').click();
  await tick(30);
  ok(!!document.querySelector('#quickInput'), '待办模式有快速输入');
  ok(document.querySelectorAll('#view-tasks .task-card').length === 3, '待办列表恢复为 3 条');

  console.log('\nI7 OpenCode 预设');
  document.querySelector('[data-tab="settings"]').click();
  await tick(20);
  document.querySelector('[data-action="fill-ai-provider"][data-provider-name="OpenCode Go"]').click();
  await tick(10);
  ok(document.querySelector('#aiBase').value === 'https://opencode.ai/inference/go/openai/v1', '填入 OpenCode Go 地址');
  ok(document.querySelector('#aiModel').value === 'glm-5.3', '填入示例模型');
  ok(document.querySelector('#view-settings').textContent.includes('免费模型仅限 OpenCode 客户端'), '说明免费模型限制');
  document.querySelector('[data-action="fill-ai-provider"][data-provider-name="OpenCode Console"]').click();
  await tick(10);
  ok(document.querySelector('#aiBase').value === 'https://opencode.ai/inference/openai/v1', '填入 OpenCode Console 地址');

  console.log('\nI8 无运行时错误');
  ok(errors.length === 0, '没有未捕获错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  console.log(failed === 0 ? '\n交互测试全部通过' : '\n有 ' + failed + ' 项失败');
  process.exit(failed === 0 ? 0 : 1);
})().catch((err) => { console.error(err); process.exit(1); });
