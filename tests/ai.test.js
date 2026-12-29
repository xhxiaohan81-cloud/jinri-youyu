/* 真浏览器测试 AI 解析：模拟 OpenAI 兼容接口（含 CORS 预检）与失败回退 */
const { chromium } = require('playwright');
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:8765';
const MOCK_AI_URL = process.env.MOCK_AI_URL || 'http://127.0.0.1:8766';

let failed = 0;
function ok(cond, msg) { if (cond) console.log('  ✓ ' + msg); else { failed++; console.log('  ✗ ' + msg); } }

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 843 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP_URL + '/?aitest=1', { waitUntil: 'networkidle' });

  await page.click('[data-tab="settings"]');
  await page.waitForSelector('#aiForm');
  await page.fill('#aiBase', MOCK_AI_URL);
  await page.fill('#aiModel', 'mock-model');
  await page.fill('#aiKey', 'sk-test-key');
  await page.check('#aiEnabled');
  await page.click('#aiForm button[type="submit"]');
  await page.waitForTimeout(150);
  const cfg = await page.evaluate(() => JSON.parse(localStorage.getItem('autoplan.ai.v1')));
  ok(cfg && cfg.enabled && cfg.key === 'sk-test-key' && cfg.model === 'mock-model', 'AI 配置保存到 localStorage');

  console.log('\nA1 测试连接');
  await page.click('[data-action="test-ai"]');
  await page.waitForFunction(() => /连接成功|连接失败/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
  const toast1 = await page.locator('#toast').textContent();
  ok(toast1.includes('连接成功'), '连接成功（' + toast1.slice(0, 30) + '）');

  console.log('\nA2 AI 一句话解析');
  await page.click('[data-tab="tasks"]');
  await page.fill('#quickInput', '周五前把报告交掉，大概2小时，很急');
  await page.click('#quickBtn');
  await page.waitForSelector('.task-card', { timeout: 8000 });
  await page.waitForTimeout(200);
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('autoplan.v2')));
  const t = st.tasks[0];
  ok(st.tasks.length === 1 && t.title === '交报告', 'AI 返回的标题被使用（' + (t && t.title) + '）');
  ok(t.minutes === 120 && t.priority === 3, 'AI 返回的时长/优先级被使用');
  ok(t.deadline === new Date(2027, 0, 1, 18, 0).getTime(), 'AI 返回的本地时间被正确解析');
  ok(t.notes === '周五前交', 'AI 返回的备注被保留');
  const toastAdd = await page.locator('#toast').textContent();
  ok(toastAdd.includes('AI'), '添加提示标明使用了 AI（' + toastAdd + '）');

  console.log('\nA3 AI 失败自动回退本地解析');
  await page.fill('#quickInput', '触发失败 读书 30分钟');
  await page.click('#quickBtn');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('autoplan.v2')).tasks.length === 2, null, { timeout: 10000 });
  await page.waitForTimeout(200);
  const st2 = await page.evaluate(() => JSON.parse(localStorage.getItem('autoplan.v2')));
  const t2 = st2.tasks.find((x) => x.id !== t.id);
  ok(!!t2 && t2.title.includes('读书') && t2.minutes === 30, '失败后回退本地解析并添加任务（' + (t2 && t2.title) + '）');
  const toastFallback = await page.locator('#toast').textContent();
  ok(/本地解析|已添加/.test(toastFallback), '有回退/添加提示（' + toastFallback + '）');

  console.log('\nA4 AI Key 不进入备份状态');
  const rawState = await page.evaluate(() => localStorage.getItem('autoplan.v2'));
  ok(!rawState.includes('sk-test-key'), '任务状态中不含 Key');

  console.log('\nA5 无运行时错误');
  ok(errors.length === 0, '没有未捕获错误' + (errors.length ? '：' + errors.join(' | ') : ''));

  await browser.close();
  console.log(failed === 0 ? '\nAI 流程测试全部通过' : '\n有 ' + failed + ' 项失败');
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
