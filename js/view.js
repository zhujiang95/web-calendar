// ===== 视图渲染层：年视图 / 月视图 / 周视图 =====

const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];
// 可选年份范围：固定 100 年
const YEAR_MIN = 2023, YEAR_MAX = 2123;
// 12 个月各一色的淡彩底色，呼应纸质计划日历
const MONTH_COLORS = [
  '#f8cdd4', '#fbe0c3', '#e6d6f7', '#cfe3f8', '#faedc1', '#d5ecc9',
  '#c7e6d9', '#f9d2cb', '#dde7d4', '#cdd9e8', '#d9eccc', '#f6d6e3'
];

function pad(n) {
  return String(n).padStart(2, '0');
}

function dateStr(y, m, d) {
  return `${y}-${pad(m)}-${pad(d)}`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// 生成日期格子的公共片段（年/月视图用）
const PHASE_CHAR = { jing: '经', luan: '卵', pao: '泡', huang: '黄' };
const PHASE_NAME = { jing: '经期', luan: '排卵期', pao: '卵泡期', huang: '黄体期' };

function dayCellHtml(y, m, d, size) {
  const ds = dateStr(y, m, d);
  const wd = new Date(y, m - 1, d).getDay();
  const notes = Store.getDay(ds);
  let inner = '';
  if (size === 'sm') {
    // 年视图：紧凑格子，最多显示 4 条摘要
    const lines = notes.slice(0, 4).map(n => escapeHtml(n.text)).join('<br>');
    const more = notes.length > 4 ? `<span class="more">+${notes.length - 4}</span>` : '';
    inner = `<div class="note">${lines}${more}</div>`;
  } else {
    // 月视图：显示全部摘要
    inner = `<div class="note">${notes.map(n => escapeHtml(n.text)).join('<br>')}</div>`;
  }
  const wdCls = wd === 0 ? ' sun we-sun' : wd === 6 ? ' sat we-sat' : '';
  return `<div class="day-cell${wdCls}" data-date="${ds}">` +
    `<span class="d${wd === 0 ? ' sun' : wd === 6 ? ' sat' : ''}">${d}</span>` +
    lunarLineHtml(y, m, d, size) +
    cellBadgesHtml(y, m, d) +
    `${inner}</div>`;
}

// 日期格右上角角标：蛋糕(生日) + 休/班 + 经期阶段，自动从右向左排列
function cellBadgesHtml(y, m, d) {
  const ds = dateStr(y, m, d);
  const lu = typeof LunarCal !== 'undefined' ? LunarCal.get(y, m, d) : null;
  const holiday = lu && lu.holiday
    ? (lu.holiday === 'rest' ? '<i class="rest" title="放假">休</i>'
                             : '<i class="work" title="调休上班">班</i>')
    : '';
  const ph = typeof Period !== 'undefined' ? Period.phase(ds) : null;
  const phase = ph ? `<i class="phase ph-${ph}" title="${PHASE_NAME[ph]}">${PHASE_CHAR[ph]}</i>` : '';
  const who = typeof Birthday !== 'undefined' ? Birthday.getFor(ds) : null;
  const cake = who ? `<i class="cake" title="生日：${escapeHtml(who)}">🎂</i>` : '';
  if (!holiday && !phase && !cake) return '';
  // row-reverse：DOM 里第一个元素排在最右侧
  return `<span class="badges">${cake}${holiday}${phase}</span>`;
}

// 迷你月历缩略图：周日开头的周行网格，仿纸质日历左块
function miniMonthHtml(y, m) {
  const lead = new Date(y, m - 1, 1).getDay(); // 0=周日，与纸历一致
  const days = new Date(y, m, 0).getDate();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span></span>';
  for (let d = 1; d <= days; d++) cells += `<span>${d}</span>`;
  return `<div class="mini-cal">${cells}</div>`;
}

// ===== 年视图：12 行平铺，一天一格 =====
function renderYear(main) {
  const y = state.year;
  let html = '<div class="year-view">';
  for (let m = 1; m <= 12; m++) {
    const days = new Date(y, m, 0).getDate();
    const en = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long' }).toUpperCase();
    html += `<div class="month-row" style="--row-color:${MONTH_COLORS[m - 1]}">`;
    html += `<div class="month-head" data-jump="${m}" title="点击进入月视图">` +
      `<div class="mh-left">` +
      `<div class="month-num">${pad(m)}</div>` +
      `<div class="month-en">-${en}-</div>` +
      `</div>` +
      miniMonthHtml(y, m) +
      `</div>`;
    html += '<div class="month-cells">';
    for (let d = 1; d <= 31; d++) {
      if (d > days) {
        html += '<div class="day-cell empty"></div>';
      } else {
        html += dayCellHtml(y, m, d, 'sm');
      }
    }
    html += '</div></div>';
  }
  html += '</div>';
  main.innerHTML = html;
}

// ===== 月视图：按周分行的传统月历 =====
function renderMonth(main) {
  const y = state.year, m = state.month;
  const days = new Date(y, m, 0).getDate();
  // 周一为一周起点
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;

  let html = `<div class="month-view" style="--row-color:${MONTH_COLORS[m - 1]}">`;
  html += '<div class="week-header">';
  for (const w of ['一', '二', '三', '四', '五', '六', '日']) {
    html += `<div class="week-name">${w}</div>`;
  }
  html += '</div><div class="month-grid">';
  for (let i = 0; i < lead; i++) html += '<div class="day-cell empty"></div>';
  for (let d = 1; d <= days; d++) {
    html += dayCellHtml(y, m, d, 'md');
  }
  html += '</div></div>';
  main.innerHTML = html;
}

// ===== 周视图：当前周的 7 列 =====
function renderWeek(main) {
  const start = state.weekAnchor; // 周一日期
  let html = '<div class="week-view">';
  for (let i = 0; i < 7; i++) {
    const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const ds = dateStr(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    const notes = Store.getDay(ds);
    const isToday = ds === todayStr();
    const lu = LunarCal.get(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    const lunarTxt = lu ? (lu.festival || lu.day) : '';
    const ph = Period.phase(ds);
    const phaseTxt = ph ? `<span class="week-phase ph-${ph}" title="${PHASE_NAME[ph]}">${PHASE_CHAR[ph]}</span>` : '';
    const who = Birthday.getFor(ds);
    const cakeTxt = who ? `<span class="week-cake" title="生日：${escapeHtml(who)}">🎂</span>` : '';
    html += `<div class="week-col${isToday ? ' today' : ''}" data-date="${ds}">` +
      `<div class="week-col-head">${dt.getMonth() + 1}/${dt.getDate()} 周${WEEK_CN[dt.getDay()]}` +
      (lunarTxt || phaseTxt || cakeTxt ? `<div class="week-lunar${lu && lu.festival ? ' fest' : ''}">${escapeHtml(lunarTxt)}${holidayBadgeHtml(dt.getFullYear(), dt.getMonth() + 1, dt.getDate())}${phaseTxt}${cakeTxt}</div>` : '') +
      `</div>` +
      `<div class="week-col-body">${notes.map((n, i) =>
        `<div class="week-entry">${i + 1}. ${escapeHtml(n.text)}</div>`).join('') ||
      '<div class="week-empty">点击添加</div>'}</div></div>`;
  }
  html += '</div>';
  main.innerHTML = html;
}

function todayStr() {
  const t = new Date();
  return dateStr(t.getFullYear(), t.getMonth() + 1, t.getDate());
}
