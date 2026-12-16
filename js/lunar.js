// ===== 农历/节假日适配层（依赖 js/lib/lunar.js，未加载成功时优雅降级） =====

const LunarCal = {
  cache: new Map(),

  // 返回 { day: '初八', festival: '春节'|'', holiday: 'rest'|'work'|null } 或 null
  get(y, m, d) {
    const key = y * 10000 + m * 100 + d;
    if (this.cache.has(key)) return this.cache.get(key);
    let info = null;
    if (typeof Solar !== 'undefined') {
      try {
        const solar = Solar.fromYmd(y, m, d);
        const lunar = solar.getLunar();
        // 红字标签优先级：农历节日 > 节气 > 公历节日，都没有则显示农历日
        const fest = lunar.getFestivals().concat(solar.getFestivals());
        const jieqi = lunar.getJieQi();
        info = {
          day: lunar.getDayInChinese(),
          festival: fest[0] || jieqi || '',
          holiday: getHolidayBadge(y, m, d, lunar)
        };
      } catch (e) {
        info = null;
      }
    }
    this.cache.set(key, info);
    return info;
  }
};

// 休/班判定：
// 1) 优先用 HolidayUtil 官方安排（内置 2002-2025 + js/holiday-data.js 追加的年份），
//    整段假期和调休上班都准确；
// 2) 没有官方数据的年份（如未公布的未来年份），降级为法定节假日当天标注。
function getHolidayBadge(y, m, d, lunar) {
  if (typeof HolidayUtil !== 'undefined') {
    const h = HolidayUtil.getHoliday(y, m, d);
    if (h) return h.isWork() ? 'work' : 'rest';
  }
  return statutoryRest(m, d, lunar) ? 'rest' : null;
}

// 法定节假日当天（无官方安排年份的兜底）
function statutoryRest(m, d, lunar) {
  if (m === 1 && d === 1) return true;                 // 元旦
  if (m === 5 && d === 1) return true;                 // 劳动节
  if (m === 10 && d <= 3) return true;                 // 国庆
  const lm = lunar.getMonth(), ld = lunar.getDay();
  if (lm === 1 && ld >= 1 && ld <= 3) return true;     // 春节（初一至初三）
  if (lm === 5 && ld === 5) return true;               // 端午
  if (lm === 8 && ld === 15) return true;              // 中秋
  if (lunar.getJieQi() === '清明') return true;        // 清明
  return false;
}

// 日期格里的农历文字行：节日/节气红字，否则农历日（角标由 view.js 的 cellBadgesHtml 统一生成）
// sm=年视图紧凑格：超长节日名截断，防止撑破格子
function lunarLineHtml(y, m, d, size) {
  const lu = typeof LunarCal !== 'undefined' ? LunarCal.get(y, m, d) : null;
  if (!lu) return '';
  const maxLen = size === 'sm' ? 6 : 12;
  let label = lu.festival || lu.day;
  if (label.length > maxLen) label = label.slice(0, maxLen) + '…';
  const cls = lu.festival ? 'lunar fest' : 'lunar';
  return `<div class="${cls}">${escapeHtml(label)}</div>`;
}

// 休/班角标（周视图头部用）
function holidayBadgeHtml(y, m, d) {
  const lu = typeof LunarCal !== 'undefined' ? LunarCal.get(y, m, d) : null;
  if (!lu || !lu.holiday) return '';
  return lu.holiday === 'rest' ? '<span class="week-badge wb-rest">休</span>'
                               : '<span class="week-badge wb-work">班</span>';
}

// 弹窗标题用农历日期：如"冬月十四"（农历月+日）
function lunarDateLabel(y, m, d) {
  if (typeof Solar === 'undefined') return '';
  try {
    const lunar = Solar.fromYmd(y, m, d).getLunar();
    const mCn = lunar.getMonthInChinese();
    const monthTxt = mCn.endsWith('月') ? mCn : mCn + '月';
    return `农历${monthTxt}${lunar.getDayInChinese()}`;
  } catch (e) {
    return '';
  }
}

// 黄历宜/忌（弹窗竖排展示用）
function yiJiData(y, m, d) {
  if (typeof Solar === 'undefined') return null;
  try {
    const lunar = Solar.fromYmd(y, m, d).getLunar();
    return { yi: lunar.getDayYi(), ji: lunar.getDayJi() };
  } catch (e) {
    return null;
  }
}

// 干支年 + 生肖（用于年份下拉框选项）
// 用年中日期取"该年开始的农历年"，避免 1 月初被算进上一个农历年
function lunarYearParts(y) {
  if (typeof Lunar === 'undefined') return null;
  try {
    const lunar = Lunar.fromYmd(y, 6, 1);
    return { gz: lunar.getYearInGanZhi(), sx: lunar.getYearShengXiao() };
  } catch (e) {
    return null;
  }
}
