/* 真浏览器测试：新交互（预览、任务分栏、搜索、懒加载、撤销提示、面板手势、设置跳转） */
const { chromium } = require('playwright');
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:8765';

let failed = 0;
function ok(cond, msg) { if (cond) console.log('  ✓ ' + msg); else { failed++; console.log('  ✗ ' + msg); } }

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 843 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', colorScheme: 'light'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const now = Date.now();
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const at = (offset, h, m) => { const d = new Date(today); d.setDate(d.getDate() + offset); d.setHours(h, m || 0, 0, 0); return d.getTime(); };
    const open = Array.from({ length: 5 }, (_, i) => ({
      id: 'o' + i, title: '待办' + i, minutes: 30, deadline: at(i, 18, 0), earliest: null,
      priority: 2, splittable: true, fixedStart: null, doneMinutes: 0, status: 'open',
      notes: i === 0 ? '备注内容' : '', createdAt: now - 10000 + i
    }));
    const done = Array.from({ length: 43 }, (_, i) => ({
      id: 'd' + i, title: '学习任务 ' + i, minutes: 30, deadline: null, earliest: null,
      priority: 2, splittable: true, fixedStart: null, doneMinutes: 30, status: 'done', notes: '',
      createdAt: now - 86400000 - i, completedAt: now - i * 3600000
    }));
    localStorage.setItem('autoplan.v2', JSON.stringify({
      version: 2,
      settings: { dayStart: '08:00', dayEnd: '23:00', breakMin: 10, minChunkMin: 30, horizonDays: 14, includeWeekends: true },
      fixed: [], tasks: [...open, ...done], blocks: [], createdAt: now
    }));
    localStorage.setItem('autoplan.prefs.v1', JSON.stringify({ theme: 'ocean', mode: 'light' }));
  });
  await page.goto(APP_URL + '/?interactiontest=1', { waitUntil: 'networkidle' });
  await page.click('[data-tab="tasks"]');
  await page.waitForSelector('#quickInput');

  console.log('\nR1 一句话实时预览（含中文时间）');
  await page.fill('#quickInput', '明天下午三点前交报告 90分钟 重要');
  await page.waitForTimeout(120);
  const preview = await page.locator('#quickPreview').textContent();
  ok(await page.locator('#quickPreview').evaluate((el) => el.classList.contains('show')), '预览显示');
  ok(preview.includes('交报告') && preview.includes('1小时30分钟'), '预览标题与时长');
  ok(preview.includes('15:00') && preview.includes('高优先'), '中文时间解析为 15:00，优先级正确');

  console.log('\nR2 待办 / 已完成切换');
  ok(await page.locator('.task-tabs .task-tab').count() === 2, '有 2 个分栏');
  await page.click('[data-action="task-mode"][data-mode="done"]');
  await page.waitForTimeout(150);
  ok(await page.locator('#view-tasks .task-card').count() === 30, '已完成默认渲染 30 条');
  ok(await page.locator('.done-day').count() >= 1, '按完成日期分组');
  await page.click('.load-more');
  await page.waitForTimeout(100);
  ok(await page.locator('#view-tasks .task-card').count() === 43, '点击后加载全部 43 条');
  ok(await page.locator('.load-more').count() === 0, '加载完隐藏“显示更多”');

  console.log('\nR3 搜索');
  await page.fill('#taskSearch', '学习任务 42');
  await page.waitForTimeout(120);
  ok(await page.locator('#view-tasks .task-card').count() === 1, '搜索命中 1 条');
  ok((await page.locator('.list-meta').textContent()).includes('1'), '显示匹配数量');
  await page.fill('#taskSearch', '');
  await page.waitForTimeout(120);

  console.log('\nR4 添加与撤销提示条');
  await page.click('[data-action="task-mode"][data-mode="open"]');
  await page.waitForTimeout(100);
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('autoplan.v2')).tasks.length);
  await page.fill('#quickInput', '买咖啡 20分钟');
  await page.click('#quickBtn');
  await page.waitForSelector('.toast-action');
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('autoplan.v2')).tasks.length);
  ok(after === before + 1, '添加后任务 +1');
  ok((await page.locator('.toast-action').textContent()).includes('撤销'), '提示条有“撤销”');
  await page.click('.toast-action');
  await page.waitForFunction((n) => JSON.parse(localStorage.getItem('autoplan.v2')).tasks.length === n, before);
  ok(true, '点撤销恢复任务数');

  console.log('\nR5 底部面板手势与 Esc');
  await page.click('[data-tab="today"]');
  await page.waitForTimeout(100);
  await page.click('#fabAdd');
  await page.waitForSelector('#sheet .sheet-grab');
  await page.waitForTimeout(320);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  ok(await page.locator('#overlay').isHidden(), 'Escape 关闭面板');
  await page.click('#fabAdd');
  await page.waitForSelector('#sheet .sheet-grab');
  await page.waitForTimeout(320);
  const box = await page.locator('.sheet-grab').boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 180, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  }
  ok(await page.locator('#overlay').isHidden(), '向下拖动手柄关闭面板');

  console.log('\nR6 设置分区跳转');
  await page.click('[data-tab="settings"]');
  await page.waitForSelector('.settings-nav');
  ok(await page.locator('.settings-nav .chip').count() === 6, '有 6 个分区入口');
  await page.click('[data-action="jump-settings"][data-target="rulesCard"]');
  await page.waitForTimeout(700);
  const jump = await page.evaluate(() => ({
    scrollY: window.scrollY,
    top: document.querySelector('#rulesCard').getBoundingClientRect().top
  }));
  ok(jump.scrollY > 50 && jump.top > 0 && jump.top < 140, '跳转到排程规则区域（top=' + Math.round(jump.top) + '）');

  console.log('\nR7 无运行时错误');
  ok(errors.length === 0, '没有未捕获错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  await browser.close();
  console.log(failed === 0 ? '\n交互真浏览器测试全部通过' : '\n有 ' + failed + ' 项失败');
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
