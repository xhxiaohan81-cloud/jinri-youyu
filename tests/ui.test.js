/* 用 jsdom 做一次界面冒烟测试：加载页面、加任务、改任务、完成、切页、本地存储 */
const fs = require('fs');
const { JSDOM } = require('jsdom');
const path = require('path');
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

  window.eval(fs.readFileSync(APP + 'scheduler.js', 'utf8'));
  window.eval(fs.readFileSync(APP + 'app.js', 'utf8'));
  await tick(80);

  console.log('\nU1 首屏');
  ok(!!document.querySelector('#view-today .week-strip'), '今日页渲染出周条');
  ok(!!document.querySelector('#view-today .date-tile'), '今日页渲染出日期牌');
  ok(document.querySelectorAll('#view-today .week-day').length === 7, '周条有 7 天');
  ok(document.querySelector('#view-today').textContent.includes('还没有任务'), '空状态提示');

  console.log('\nU2 一句话添加');
  document.querySelector('[data-tab="tasks"]').click();
  await tick(20);
  const input = document.querySelector('#quickInput');
  input.value = '写周报 2小时 明天18点前 重要';
  document.querySelector('#quickForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(60);
  let stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.tasks.length === 1, '任务写入 localStorage');
  ok(stored.tasks[0].title === '写周报', '标题解析为“写周报”');
  ok(stored.tasks[0].minutes === 120 && stored.tasks[0].priority === 3, '时长 120、优先级高');
  ok(stored.blocks.length > 0, '自动生成了日程时段');
  ok(document.querySelector('#view-tasks').textContent.includes('写周报'), '任务列表显示新任务');
  ok(document.querySelectorAll('#view-tasks .task-card').length === 1, '任务卡片数量为 1');

  console.log('\nU3 今日 / 安排 页');
  document.querySelector('[data-tab="today"]').click();
  await tick(10);
  ok(document.querySelectorAll('#view-today .block').length > 0, '今日页出现排好的时段');
  document.querySelector('[data-tab="plan"]').click();
  await tick(10);
  ok(document.querySelectorAll('#view-plan .block').length > 0, '安排页出现时段');
  ok(document.querySelector('#view-plan').textContent.includes('未来安排'), '安排页标题');

  console.log('\nU4 详细表单添加固定任务');
  document.querySelector('#fabAdd').click();
  await tick(10);
  ok(!document.querySelector('#overlay').hidden, '弹出添加任务面板');
  document.querySelector('#tTitle').value = '每周例会';
  document.querySelector('#tMinutes').value = '60';
  const fixedCb = document.querySelector('#tFixed');
  fixedCb.checked = true;
  fixedCb.dispatchEvent(new window.Event('change', { bubbles: true }));
  ok(!document.querySelector('#fixedFields').hidden, '勾选固定时间后显示日期时间');
  const fixedDate = new Date();
  fixedDate.setDate(fixedDate.getDate() + 1);
  const fixedDateStr = fixedDate.getFullYear() + '-' + String(fixedDate.getMonth() + 1).padStart(2, '0') + '-' + String(fixedDate.getDate()).padStart(2, '0');
  document.querySelector('#tFixedDate').value = fixedDateStr;
  document.querySelector('#tFixedTime').value = '10:00';
  document.querySelector('#taskForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(40);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.tasks.length === 2, '第二个任务已添加');
  const fixedTask = stored.tasks.find((t) => t.title === '每周例会');
  ok(fixedTask && fixedTask.fixedStart === new Date(fixedDate.getFullYear(), fixedDate.getMonth(), fixedDate.getDate(), 10, 0).getTime(), 'fixedStart 正确');
  ok(document.querySelector('#overlay').hidden, '保存后关闭面板');
  const fixedBlock = stored.blocks.find((b) => b.taskId === fixedTask.id);
  ok(!!fixedBlock && new Date(fixedBlock.start).getHours() === 10, '固定任务生成 10:00 时段');

  console.log('\nU5 编辑任务时长并重排');
  document.querySelector('[data-tab="tasks"]').click();
  await tick(10);
  const card = Array.from(document.querySelectorAll('#view-tasks .task-card')).find((c) => c.textContent.includes('写周报'));
  card.querySelector('.task-main').click();
  await tick(10);
  document.querySelector('#tMinutes').value = '60';
  document.querySelector('#taskForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(40);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.tasks.find((t) => t.title === '写周报').minutes === 60, '时长已改为 60');
  const totalForTask = stored.blocks.filter((b) => b.taskId === stored.tasks.find((t) => t.title === '写周报').id)
    .reduce((s, b) => s + (b.end - b.start) / 60000, 0);
  ok(totalForTask === 60, '重排后该任务总时段为 60 分钟（实际 ' + totalForTask + '）');

  console.log('\nU6 完成一个时段 / 撤销');
  document.querySelector('[data-tab="today"]').click();
  await tick(10);
  const check = document.querySelector('#view-today .block .check');
  ok(!!check, '存在完成按钮');
  check.click();
  await tick(30);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.tasks.some((t) => t.status === 'done' || t.doneMinutes > 0), '点击后记录了完成进度');
  document.querySelector('#undoBtn').click();
  await tick(30);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.tasks.every((t) => t.status !== 'done' && t.doneMinutes === 0), '撤销恢复了完成前状态');

  console.log('\nU7 设置：规则与固定日程');
  document.querySelector('[data-tab="settings"]').click();
  await tick(10);
  document.querySelector('#sHorizon').value = '7';
  document.querySelector('#settingsForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(30);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.settings.horizonDays === 7, '规划天数已保存为 7');
  document.querySelector('#fTitle').value = '上班';
  const firstDay = document.querySelector('input[name="fdays"]');
  firstDay.checked = true;
  document.querySelector('#fStart').value = '09:00';
  document.querySelector('#fEnd').value = '18:00';
  document.querySelector('#fixedForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(30);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.fixed.length === 1 && stored.fixed[0].title === '上班', '固定日程已添加');

  console.log('\nU8 面板关闭与 AI 设置');
  document.querySelector('#fabAdd').click();
  await tick(10);
  document.querySelector('.sheet [data-close]').click();
  await tick(10);
  ok(document.querySelector('#overlay').hidden, '关闭按钮可关闭面板');
  document.querySelector('#aiBase').value = 'https://example.com';
  document.querySelector('#aiModel').value = 'test-model';
  document.querySelector('#aiKey').value = 'sk-test';
  document.querySelector('#aiEnabled').checked = false;
  document.querySelector('#aiForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(20);
  const ai = JSON.parse(window.localStorage.getItem('autoplan.ai.v1'));
  ok(ai && ai.baseUrl === 'https://example.com' && ai.key === 'sk-test', 'AI 配置单独保存');
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(!JSON.stringify(stored).includes('sk-test'), '备份状态里不包含 API Key');

  console.log('\nU9 导入导出（构建函数）');
  ok(typeof window.Scheduler.buildICS === 'function', 'ICS 构建函数存在');
  document.querySelector('[data-action="export-ics"]');
  ok(!!document.querySelector('#importFile'), '隐藏的文件输入存在');

  console.log('\nU11 主题颜色与深浅模式');
  const swatches = document.querySelectorAll('#view-settings .theme-swatch');
  ok(swatches.length === 5, '有 5 个主题色可选');
  document.querySelector('#view-settings .theme-swatch[data-theme="ocean"]').click();
  await tick(20);
  ok(document.documentElement.getAttribute('data-theme') === 'ocean', '点击后 data-theme 变为 ocean');
  let prefs = JSON.parse(window.localStorage.getItem('autoplan.prefs.v1'));
  ok(prefs.theme === 'ocean', '主题色写入本地');
  const darkRadio = document.querySelector('input[name="colorMode"][value="dark"]');
  darkRadio.checked = true;
  darkRadio.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(10);
  ok(document.documentElement.getAttribute('data-scheme') === 'dark', '深色模式生效');
  document.querySelector('[data-tab="today"]').click();
  await tick(10);
  ok(document.documentElement.getAttribute('data-theme') === 'ocean', '切换页面后主题保持');
  const selectedBefore = document.querySelector('#view-today .week-day.selected').dataset.day;
  document.querySelector('[data-action="next-week"]').click();
  await tick(10);
  const selectedAfter = document.querySelector('#view-today .week-day.selected').dataset.day;
  ok(Number(selectedAfter) - Number(selectedBefore) === 7 * 86400000, '下一周切换选中日期');
  const backToday = document.querySelector('#view-today [data-action="go-today"]');
  ok(!!backToday, '非今天时出现“回到今天”');
  backToday.click();
  await tick(10);
  ok(!!document.querySelector('#view-today .week-day.today.selected'), '回到今天后今天被选中');
  const otherDay = Array.from(document.querySelectorAll('#view-today .week-day')).find((b) => !b.classList.contains('today'));
  otherDay.click();
  await tick(10);
  ok(!document.querySelector('#view-today .week-day.today.selected'), '可以选其他日期');

  console.log('\nU12 课程表导入与管理');
  document.querySelector('[data-tab="settings"]').click();
  await tick(20);
  ok(!!document.querySelector('#courseCard [data-action="open-courses"]'), '设置里有课程表入口');
  document.querySelector('#courseCard [data-action="open-courses"]').click();
  await tick(20);
  ok(!document.querySelector('#overlay').hidden && !!document.querySelector('#courseText'), '打开课程表面板');
  const nowForCourse = new Date();
  const mondayForCourse = new Date(nowForCourse);
  mondayForCourse.setHours(0, 0, 0, 0);
  mondayForCourse.setDate(mondayForCourse.getDate() - ((mondayForCourse.getDay() + 6) % 7));
  const termStr = mondayForCourse.getFullYear() + '-' + String(mondayForCourse.getMonth() + 1).padStart(2, '0') + '-' + String(mondayForCourse.getDate()).padStart(2, '0');
  document.querySelector('#courseTerm').value = termStr;
  document.querySelector('#courseTerm').dispatchEvent(new window.Event('change', { bubbles: true }));
  const courseText = document.querySelector('#courseText');
  courseText.value = '高等数学 周二 1-2节 1-16周 教A101 张老师\n大学英语 周三 3-4节 1-16周(双) 外语楼203';
  document.querySelector('[data-action="import-course-text"]').click();
  await tick(60);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  let courses = stored.fixed.filter((f) => f.kind === 'course');
  ok(courses.length === 2, '文字导入 2 节课程');
  const math = courses.find((c) => c.title === '高等数学');
  ok(math && math.days[0] === 2 && math.start === '08:00' && math.end === '09:40', '课程时间/星期正确');
  ok(math && math.periodStart === 1 && math.periodEnd === 2, '保留节次信息');
  ok(math && Array.isArray(math.weeks) && math.weeks.length === 16 && math.termStart === mondayForCourse.getTime(), '周次与第1周周一保存正确');
  ok(math && math.room === '教A101' && math.teacher === '张老师', '地点/老师保存正确');
  ok(document.querySelectorAll('#sheet .course-row').length === 2, '课程面板刷新显示 2 节课');
  // 手动添加
  document.querySelector('#cName').value = '体育';
  document.querySelector('#cDay').value = '5';
  document.querySelector('#cWeeks').value = '1-16周';
  document.querySelector('#cStartP').value = '5';
  document.querySelector('#cEndP').value = '6';
  document.querySelector('#cRoom').value = '操场';
  document.querySelector('#courseManualForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(40);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  courses = stored.fixed.filter((f) => f.kind === 'course');
  const pe = courses.find((c) => c.title === '体育');
  ok(courses.length === 3 && !!pe, '手动添加课程成功');
  ok(pe && pe.start === '14:00' && pe.end === '15:40' && pe.periodStart === 5 && pe.periodEnd === 6, '手动课程按节次换算时间');
  // 节次时间设置联动
  const p5s = document.querySelector('#periodForm [data-period-start="4"]');
  const p6e = document.querySelector('#periodForm [data-period-end="5"]');
  p5s.value = '14:10';
  p6e.value = '15:50';
  document.querySelector('#periodForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(40);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.settings.periodTimes[4].start === '14:10' && stored.settings.periodTimes[5].end === '15:50', '节次时间已保存');
  const pe2 = stored.fixed.find((f) => f.kind === 'course' && f.title === '体育');
  ok(pe2 && pe2.start === '14:10' && pe2.end === '15:50', '按节次添加的课程时间已同步');
  const math2 = stored.fixed.find((f) => f.kind === 'course' && f.title === '高等数学');
  ok(math2 && math2.start === '08:00' && math2.end === '09:40', '其他节次课程不受影响');
  // 删除与清空
  document.querySelector('#sheet [data-action="delete-course"]').click();
  await tick(40);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.fixed.filter((f) => f.kind === 'course').length === 2, '删除一节课程');
  document.querySelector('[data-action="clear-courses"]').click();
  await tick(40);
  stored = JSON.parse(window.localStorage.getItem('autoplan.v2'));
  ok(stored.fixed.filter((f) => f.kind === 'course').length === 0, '清空全部课程');
  document.querySelector('#sheet [data-close]').click();
  await tick(20);
  // 今日/安排页能显示课程
  document.querySelector('[data-tab="settings"]').click();
  await tick(10);
  document.querySelector('#courseCard [data-action="open-courses"]').click();
  await tick(20);
  document.querySelector('#courseTerm').value = termStr;
  document.querySelector('#courseText').value = '线性代数 周一 3-4节 1-16周 教B101';
  document.querySelector('[data-action="import-course-text"]').click();
  await tick(40);
  document.querySelector('#sheet [data-close]').click();
  await tick(20);
  const todayWd = new Date().getDay();
  document.querySelector('[data-tab="today"]').click();
  await tick(20);
  const todayChip = document.querySelector('#view-today .week-day.today');
  if (todayChip) { todayChip.click(); await tick(20); }
  const hasCourseToday = todayWd === 1;
  if (hasCourseToday) {
    ok(document.querySelectorAll('#view-today .fixed-block.course').length > 0, '当天有课时在日程页显示课程占用');
  } else {
    ok(document.querySelectorAll('#view-today .fixed-block.course').length === 0, '非周一不在日程页显示周一课程');
  }
  document.querySelector('[data-tab="plan"]').click();
  await tick(20);
  ok(document.querySelectorAll('#view-plan .fixed-block.course').length > 0, '安排页显示未来课程占用');

  console.log('\nU10 无运行时错误');
  ok(errors.length === 0, '没有未捕获错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  console.log(failed === 0 ? '\n界面冒烟测试全部通过' : '\n有 ' + failed + ' 项失败');
  process.exit(failed === 0 ? 0 : 1);
})().catch((err) => { console.error(err); process.exit(1); });
