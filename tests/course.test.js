/* 真浏览器测试：课程表本地导入、AI 文字/图片、ICS、手动与节次、界面与排程 */
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:8765';
const MOCK_AI_URL = process.env.MOCK_AI_URL || 'http://127.0.0.1:8766';

let failed = 0;
function ok(cond, msg) { if (cond) console.log('  ✓ ' + msg); else { failed++; console.log('  ✗ ' + msg); } }
function pad2(n) { return String(n).padStart(2, '0'); }
function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youyu-course-'));
  const today = new Date();
  const today0 = new Date(today); today0.setHours(0, 0, 0, 0);
  const monday = new Date(today0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const nextMonday = new Date(monday); nextMonday.setDate(nextMonday.getDate() + 7);
  const icsDate = nextMonday.getFullYear() + pad2(nextMonday.getMonth() + 1) + pad2(nextMonday.getDate());
  const icsPath = path.join(tmpDir, 'course-test.ics');
  fs.writeFileSync(icsPath, [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT',
    'SUMMARY:ICS数据结构', 'LOCATION:信息楼101',
    'DTSTART:' + icsDate + 'T140000', 'DTEND:' + icsDate + 'T154000',
    'RRULE:FREQ=WEEKLY;COUNT=16', 'DESCRIPTION:任课教师: 王老师',
    'END:VEVENT', 'END:VCALENDAR'
  ].join('\r\n'));

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 843 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(APP_URL + '/?coursetest=1', { waitUntil: 'networkidle' });

  const getState = () => page.evaluate(() => JSON.parse(localStorage.getItem('autoplan.v2')));
  const coursesOf = async () => (await getState()).fixed.filter((f) => f.kind === 'course');

  // 配置模拟 AI
  await page.click('[data-tab="settings"]');
  await page.waitForSelector('#aiForm');
  await page.fill('#aiBase', MOCK_AI_URL);
  await page.fill('#aiModel', 'mock-model');
  await page.fill('#aiKey', 'sk-test');
  await page.check('#aiEnabled');
  await page.click('#aiForm button[type="submit"]');
  await page.waitForTimeout(100);

  console.log('\nK1 打开课程表面板');
  await page.click('#courseCard [data-action="open-courses"]');
  await page.waitForSelector('#courseText');
  ok((await page.locator('.sheet-head h2').textContent()).includes('课程表'), '面板标题');
  ok(await page.locator('[data-action="import-course-ai"]').count() === 1, 'AI 已开启时显示 AI 解析按钮');
  const termStr = ymd(monday);
  await page.fill('#courseTerm', termStr);
  ok((await page.locator('#courseTermHint').textContent()).includes('第 1 周'), '第1周提示');

  console.log('\nK2 本地文字解析');
  await page.fill('#courseText', '高等数学 周一 1-2节 1-16周 教A101 张老师\n大学英语 周三 3-4节 1-16周(双) 外语楼203');
  await page.click('[data-action="import-course-text"]');
  await page.waitForSelector('#sheet .course-row');
  let courses = await coursesOf();
  ok(courses.length === 2, '导入 2 节课程');
  const math = courses.find((c) => c.title === '高等数学');
  ok(math && math.days[0] === 1 && math.start === '08:00' && math.end === '09:40', '时间/星期正确');
  ok(math && math.weekCount === undefined && Array.isArray(math.weeks) && math.weeks.length === 16, '16 周周次');
  ok(math && math.termStart === monday.getTime(), '第1周周一按周一归一化');
  ok(math && math.room === '教A101' && math.teacher === '张老师' && math.periodStart === 1, '地点/老师/节次');
  const eng = courses.find((c) => c.title === '大学英语');
  ok(eng && eng.weeks.length === 8 && eng.weeks[0] === 2 && eng.weeks.every((w) => w % 2 === 0), '双周解析');
  ok((await page.locator('#sheet .course-row').count()) === 2, '面板显示课程列表');
  ok((await page.locator('#toast').textContent()).includes('本地解析'), '导入提示');

  console.log('\nK3 AI 文字解析');
  await page.click('[data-action="clear-courses"]');
  await page.waitForTimeout(120);
  await page.fill('#courseText', '任意课程表文字，由 AI 解析');
  await page.click('[data-action="import-course-ai"]');
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem('autoplan.v2'));
    return s.fixed.some((f) => f.kind === 'course' && f.title === 'AI高等数学');
  }, null, { timeout: 10000 });
  courses = await coursesOf();
  ok(courses.length === 2, 'AI 导入 2 节课程');
  ok(courses.some((c) => c.title === 'AI高等数学' && c.start === '08:00' && c.periodStart === 1), 'AI 节次换算时间');
  ok(courses.some((c) => c.title === 'AI大学英语' && c.weeks.length === 8), 'AI 周次数组');

  console.log('\nK4 图片识别（AI 视觉）');
  await page.click('[data-action="clear-courses"]');
  await page.waitForTimeout(120);
  await page.setInputFiles('#courseFile', path.resolve(__dirname, '..', 'icon-192.png'));
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem('autoplan.v2'));
    return s.fixed.some((f) => f.kind === 'course' && f.title === '图片课程');
  }, null, { timeout: 10000 });
  courses = await coursesOf();
  ok(courses.length === 1 && courses[0].title === '图片课程', '图片识别导入课程');
  ok(courses[0].room === '图A' && courses[0].teacher === '图老师', '图片识别字段');
  await page.waitForTimeout(150);

  console.log('\nK5 ICS 文件导入');
  await page.click('[data-action="clear-courses"]');
  await page.waitForTimeout(120);
  await page.setInputFiles('#courseFile', icsPath);
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem('autoplan.v2'));
    return s.fixed.some((f) => f.kind === 'course' && f.title === 'ICS数据结构');
  }, null, { timeout: 10000 });
  courses = await coursesOf();
  const icsCourse = courses.find((c) => c.title === 'ICS数据结构');
  ok(!!icsCourse && icsCourse.room === '信息楼101' && icsCourse.teacher === '王老师', 'ICS 字段');
  ok(icsCourse && icsCourse.weeks.length === 16 && icsCourse.start === '14:00' && icsCourse.end === '15:40', 'ICS 周次与时间');
  ok(icsCourse && new Date(icsCourse.termStart).getDate() === nextMonday.getDate(), 'ICS termStart 为首个事件日期');

  console.log('\nK6 手动添加 + 节次时间联动');
  await page.click('#sheet details:nth-of-type(2) summary');
  await page.fill('#cName', '体育');
  await page.selectOption('#cDay', '5');
  await page.fill('#cWeeks', '1-16周');
  await page.selectOption('#cStartP', '5');
  await page.selectOption('#cEndP', '6');
  await page.fill('#cRoom', '操场');
  await page.locator('#courseManualForm button[type="submit"]').click();
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem('autoplan.v2'));
    return s.fixed.some((f) => f.kind === 'course' && f.title === '体育');
  }, null, { timeout: 6000 });
  courses = await coursesOf();
  const pe = courses.find((c) => c.title === '体育');
  ok(pe && pe.start === '14:00' && pe.end === '15:40' && pe.periodStart === 5 && pe.periodEnd === 6, '手动课程时间换算');
  // 展开节次时间并修改第5节开始、第6节结束
  await page.click('#sheet details:nth-of-type(3) summary');
  await page.fill('[data-period-start="4"]', '14:10');
  await page.fill('[data-period-end="5"]', '15:50');
  await page.locator('#periodForm button[type="submit"]').click();
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem('autoplan.v2'));
    return s.settings.periodTimes[4].start === '14:10' && s.settings.periodTimes[5].end === '15:50';
  }, null, { timeout: 6000 });
  courses = await coursesOf();
  const pe2 = courses.find((c) => c.title === '体育');
  ok(pe2.start === '14:10' && pe2.end === '15:50', '已有按节次课程同步');
  ok(courses.find((c) => c.title === 'ICS数据结构').start === '14:00', '显式时间课程不被节次修改影响');

  console.log('\nK7 课程显示与排程');
  await page.click('#sheet [data-close]');
  await page.waitForTimeout(100);
  await page.click('[data-tab="plan"]');
  await page.waitForTimeout(150);
  ok((await page.locator('#view-plan .fixed-block.course').count()) > 0, '安排页显示课程占用');
  // 添加一个与课程重叠的待办，检查它不会被排在课程时间里
  await page.click('[data-tab="tasks"]');
  await page.fill('#quickInput', '写作业 60分钟 下周一14点前');
  await page.click('#quickBtn');
  await page.waitForSelector('.task-card');
  const st = await getState();
  const ics = st.fixed.find((f) => f.title === 'ICS数据结构');
  const cDay = new Date(ics.termStart); // first occurrence
  const blocks = st.blocks;
  const overlap = blocks.some((b) => {
    // 检查任何任务块是否与下一次 ICS 课程时间（两个星期内）重叠
    for (let w = 0; w < 3; w++) {
      const s = cDay.getTime() + w * 7 * 86400000 + 14 * 3600000;
      const e = s + 100 * 60000;
      if (b.start < e && b.end > s) return true;
    }
    return false;
  });
  ok(!overlap, '任务时段避开课程');
  await page.click('[data-tab="plan"]');
  await page.waitForTimeout(150);

  console.log('\nK8 无运行时错误');
  ok(errors.length === 0, '没有未捕获错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  await browser.close();
  console.log(failed === 0 ? '\n课程表真浏览器测试全部通过' : '\n有 ' + failed + ' 项失败');
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
