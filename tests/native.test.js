/* 真浏览器测试：模拟 Android WebView 桥接，验证原生提醒/保存/通知/系统栏/返回逻辑 */
const { chromium } = require('playwright');
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:8765';

let failed = 0;
function ok(cond, msg) { if (cond) console.log('  ✓ ' + msg); else { failed++; console.log('  ✗ ' + msg); } }

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 843 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__calls = { setReminders: [], saveFile: [], requestPermission: 0, systemBars: [], sw: 0, pickLauncher: 0 };
    window.__notifStatus = 'default';
    window.__launcherIcon = 'ABO';
    window.AndroidBridge = {
      isNativeApp: () => true,
      setReminders: (json) => { window.__calls.setReminders.push(JSON.parse(json)); },
      getNotificationStatus: () => window.__notifStatus,
      requestNotificationPermission: () => { window.__calls.requestPermission++; },
      saveFile: (name, content, mime) => { window.__calls.saveFile.push({ name, content, mime }); },
      setSystemBars: (bg, dark) => { window.__calls.systemBars.push([bg, dark]); },
      getLauncherIcon: () => window.__launcherIcon,
      pickLauncherIcon: () => { window.__calls.pickLauncher++; }
    };
    if (navigator.serviceWorker && navigator.serviceWorker.register) {
      navigator.serviceWorker.register = () => { window.__calls.sw++; return Promise.reject(new Error('should not register')); };
    }
  });
  await page.goto(APP_URL + '/?nativetest=1', { waitUntil: 'networkidle' });
  await page.waitForTimeout(200);
  const calls = () => page.evaluate(() => window.__calls);

  console.log('\nN1 初始化与偏好同步');
  let c = await calls();
  ok(c.systemBars.length > 0 && c.systemBars[c.systemBars.length - 1][0] === '#F4F2EC' && c.systemBars[c.systemBars.length - 1][1] === false, '初始系统栏为浅色');
  ok(c.sw === 0, '原生模式不注册 Service Worker');

  console.log('\nN2 一天任务 → 同步原生提醒');
  await page.click('[data-tab="tasks"]');
  await page.fill('#quickInput', '写周报 30分钟');
  await page.click('#quickBtn');
  await page.waitForSelector('.task-card');
  await page.waitForTimeout(150);
  c = await calls();
  const list = c.setReminders[c.setReminders.length - 1] || [];
  ok(list.length >= 1, 'setReminders 被调用且包含任务（' + list.length + ' 条）');
  ok(list[0].title.includes('写周报') && typeof list[0].time === 'number' && list[0].time > Date.now(), '提醒包含标题和未来时间');
  ok(typeof list[0].body === 'string' && list[0].body.includes('–'), '提醒正文为时间段');

  console.log('\nN3 通知状态与权限请求');
  await page.click('[data-tab="settings"]');
  await page.waitForSelector('#view-settings');
  ok((await page.locator('#view-settings').textContent()).includes('尚未开启：点击下面按钮允许通知'), '原生模式显示专用通知说明');
  const btn = page.locator('[data-action="enable-notif"]');
  ok(await btn.count() === 1, '有开启提醒按钮');
  await btn.click();
  c = await calls();
  ok(c.requestPermission === 1, '点击后调用原生权限请求');
  await page.evaluate(() => { window.__notifStatus = 'granted'; window.__onNativeNotificationPermission(true); });
  await page.waitForTimeout(80);
  c = await calls();
  ok(c.setReminders.length >= 1, '获得权限后重新同步提醒');
  ok((await page.locator('#view-settings').textContent()).includes('已允许：到点由系统通知提醒'), '权限 granted 后文案更新');
  ok(await page.locator('[data-action="enable-notif"]').count() === 0, '已授权后隐藏开启按钮');

  console.log('\nN4 导出通过原生保存');
  await page.click('[data-action="export-json"]');
  await page.click('[data-action="export-ics"]');
  c = await calls();
  ok(c.saveFile.some((f) => f.name.endsWith('.json') && f.content.includes('写周报')), '导出 JSON 调用 saveFile');
  ok(c.saveFile.some((f) => f.name.endsWith('.ics') && f.content.includes('BEGIN:VEVENT')), '导出 ICS 调用 saveFile');
  ok(c.saveFile.every((f) => typeof f.mime === 'string' && f.mime.length > 0), '保存时带 MIME');

  console.log('\nN5 主题切换同步系统栏');
  ok((await page.locator('#view-settings').textContent()).includes('当前：阿啵'), '设置显示当前桌面图标');
  await page.click('[data-action="pick-launcher-icon"]');
  c = await calls();
  ok(c.pickLauncher === 1, '点击后调用原生图标选择');
  await page.evaluate(() => { window.__launcherIcon = 'WHALE'; window.__onLauncherIconChanged(); });
  await page.waitForTimeout(80);
  ok((await page.locator('#view-settings').textContent()).includes('当前：小鲸日历'), '切换后界面更新图标名称');
  await page.click('.theme-swatch[data-theme="ocean"]');
  await page.click('input[name="colorMode"][value="dark"]');
  await page.waitForTimeout(120);
  c = await calls();
  const lastBar = c.systemBars[c.systemBars.length - 1];
  ok(lastBar[0] === '#101410' && lastBar[1] === true, '深色时系统栏同步深色');

  console.log('\nN6 原生返回键关闭面板');
  await page.click('[data-tab="today"]');
  await page.waitForTimeout(100);
  await page.click('#fabAdd');
  await page.waitForTimeout(100);
  ok(await page.evaluate(() => window.__nativeBack()) === true, '__nativeBack 在有面板时返回 true');
  ok(await page.locator('#overlay').isHidden(), '面板已关闭');
  ok(await page.evaluate(() => window.__nativeBack()) === false, '没有面板时 __nativeBack 返回 false');

  console.log('\nN7 无运行时错误');
  ok(errors.length === 0, '没有未捕获错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  await browser.close();
  console.log(failed === 0 ? '\n原生桥接测试全部通过' : '\n有 ' + failed + ' 项失败');
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
