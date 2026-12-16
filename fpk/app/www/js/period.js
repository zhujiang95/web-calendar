// ===== 经期预测模块 =====
// 设置存储在 localStorage（key: calendar-period-v1），与记事数据独立。
// 预测模型（可按需迭代）：
//   周期第 1 天 = 经期开始日，按"经期间隔天数"循环；
//   经期 = 第 1 ~ 经期天数；
//   排卵日 = 下次经期前 14 天（周期第 cycleDays-14 天）；
//   排卵期 = 排卵日前 4 天 ~ 后 1 天；
//   排卵期之前 = 卵泡期，之后 = 黄体期。
const Period = {
  KEY: 'calendar-period-v1',
  settings: { start: '', periodDays: 5, cycleDays: 28 },

  init() {
    try {
      Object.assign(this.settings, JSON.parse(localStorage.getItem(this.KEY)) || {});
    } catch (e) { /* 忽略损坏数据 */ }
  },

  set(start, periodDays, cycleDays) {
    this.settings = {
      start: start,
      periodDays: Math.min(10, Math.max(1, periodDays | 0)),
      cycleDays: Math.min(60, Math.max(20, cycleDays | 0))
    };
    this.save();
  },

  clear() {
    this.settings.start = '';
    this.save();
  },

  save() {
    localStorage.setItem(this.KEY, JSON.stringify(this.settings));
  },

  // 返回 'jing' | 'luan' | 'pao' | 'huang' | null（未启用或日期早于开始日）
  phase(ds) {
    const st = this.settings;
    if (!st.start) return null;
    const diff = daysBetween(st.start, ds);
    if (diff < 0) return null;
    const day = diff % st.cycleDays + 1; // 周期内第几天（1 起）
    if (day <= st.periodDays) return 'jing';
    const od = st.cycleDays - 14;        // 排卵日
    const ovStart = Math.max(st.periodDays + 1, od - 4);
    const ovEnd = Math.min(st.cycleDays, od + 1);
    if (day >= ovStart && day <= ovEnd) return 'luan';
    return day < ovStart ? 'pao' : 'huang';
  }
};

function parseDs(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

function daysBetween(a, b) {
  return Math.round((parseDs(b) - parseDs(a)) / 86400000);
}
