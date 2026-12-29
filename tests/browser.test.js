/* 真浏览器（Chromium）检查：渲染、交互、主题、Service Worker 与离线回退 */
const { chromium } = require('playwright');
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:8765';

let failed = 0;
function ok(cond, msg) { if (cond) console.log('  ✓ ' + msg); else { failed++; console.log('  ✗ ' + msg); } }

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 843 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); });

  await page.goto(APP_URL + '/?pwtest=1', { waitUntil: 'networkidle' });
  console.log('\nC1 页面加载');
  ok((await page.title()) === '今日有鱼', '标题正确');
  ok(await page.locator('#view-today .week-strip').count() === 1, '周条渲染');
  ok(await page.locator('#view-today .week-day').count() === 7, '7 天日期');
  ok(await page.evaluate(() => localStorage.getItem('autoplan.v2') !== null), '状态已保存');

  console.log('\nC2 添加任务并自动排程');
  await page.click('[data-tab="tasks"]');
  await page.fill('#quickInput', '写周报 2小时 明天18点前 重要');
  await page.click('#quickBtn');
  await page.waitForSelector('.task-card');
  ok((await page.locator('.task-card').first().textContent()).includes('写周报'), '任务卡片出现');
  const state1 = await page.evaluate(() => JSON.parse(localStorage.getItem('autoplan.v2')));
  ok(state1.tasks.length === 1 && state1.blocks.length > 0, '任务和排程已写入');
  ok(state1.tasks[0].priority === 3 && state1.tasks[0].minutes === 120, '解析字段正确');

  console.log('\nC3 主题切换（真实样式）');
  await page.click('[data-tab="settings"]');
  await page.waitForSelector('.theme-swatch');
  ok(await page.locator('.theme-swatch').count() === 5, '5 个主题色按钮');
  const bgBefore = await page.evaluate(() => getComputedStyle(document.querySelector('.date-tile')).backgroundImage);
  await page.click('.theme-swatch[data-theme="clay"]');
  await page.waitForTimeout(100);
  ok((await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'clay', 'data-theme=clay');
  await page.check('input[name="colorMode"][value="dark"]');
  await page.waitForTimeout(100);
  ok((await page.evaluate(() => document.documentElement.getAttribute('data-scheme'))) === 'dark', '深色模式生效');
  const bgAfter = await page.evaluate(() => getComputedStyle(document.querySelector('.date-tile')).backgroundImage);
  ok(bgBefore !== bgAfter, '日期牌样式随主题变化');
  const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok(bodyBg === 'rgb(16, 20, 16)', '深色背景变量生效（' + bodyBg + '）');

  console.log('\nC4 刷新后保持偏好');
  await page.reload({ waitUntil: 'networkidle' });
  ok((await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'clay', '刷新后主题保持');
  ok((await page.evaluate(() => document.documentElement.getAttribute('data-scheme'))) === 'dark', '刷新后深浅模式保持');
  await page.click('[data-tab="settings"]');
  await page.waitForSelector('.theme-swatch');
  await page.check('input[name="colorMode"][value="light"]');
  await page.click('.theme-swatch[data-theme="forest"]');

  console.log('\nC5 Service Worker 与离线');
  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'no-sw';
    try {
      const reg = await navigator.serviceWorker.ready;
      return reg.active ? 'active' : 'none';
    } catch (e) { return 'error: ' + e.message; }
  });
  ok(sw === 'active', 'Service Worker 已激活（' + sw + '）');
  await page.evaluate(() => location.reload());
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  ok(controlled, '页面已受 Service Worker 控制');
  await context.setOffline(true);
  let reloadOk = true;
  try {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForSelector('#view-today .week-strip', { timeout: 8000 });
  } catch (e) { reloadOk = false; console.log('  离线加载失败：' + e.message.split('\n')[0]); }
  ok(reloadOk, '断网后仍能重新打开页面');
  if (reloadOk) {
    ok((await page.locator('.task-card').count()) > 0 || await page.locator('#view-today').count() === 1, '离线页面内容可用');
    const offlineTask = await page.evaluate(() => JSON.parse(localStorage.getItem('autoplan.v2')).tasks.some((t) => t.title === '写周报'));
    ok(offlineTask, '离线时数据仍在');
  }
  await context.setOffline(false);

  console.log('\nC6 无运行时错误');
  ok(errors.length === 0, '没有未捕获错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  await browser.close();
  console.log(failed === 0 ? '\n浏览器检查全部通过' : '\n有 ' + failed + ' 项失败');
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
