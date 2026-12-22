// ===== 生日管理模块 =====
// 数据存在 localStorage（key: calendar-birthday-v1）：
// [ { id, name, solar: 'MM-DD', lunar: { m, d } | null } ]
// 阳历生日按月-日每年循环；农历生日通过 lunar-javascript 换算为当年阳历日期。

const Birthday = {
  KEY: 'calendar-birthday-v1',
  META_KEY: 'calendar-birthday-meta-v1',
  list: [],
  // 数据版本：与 Cloud 多端共享同步使用；dirty 表示有未同步到服务器的本地改动
  meta: { ver: '', ts: 0, dirty: false },
  yearCache: {}, // { '2026': { 'MM-DD': ['姓名', ...] } }

  MONTH_NAMES: ['正月', '二月', '三月', '四月', '五月', '六月',
    '七月', '八月', '九月', '十月', '冬月', '腊月'],
  DAY_NAMES: ['初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
    '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
    '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'],

  init() {
    try {
      this.list = JSON.parse(localStorage.getItem(this.KEY)) || [];
    } catch (e) {
      this.list = [];
    }
    this.meta = Store.readMeta(this.META_KEY);
  },

  save() {
    localStorage.setItem(this.KEY, JSON.stringify(this.list));
    this.yearCache = {}; // 数据变更后清空年份缓存
    this.bump();
  },

  bump() {
    this.meta = Store.newMeta();
    this.meta.dirty = true; // 标记有未同步改动，推送成功后由 Cloud 清除
    localStorage.setItem(this.META_KEY, JSON.stringify(this.meta));
    Cloud.pushSoon();
  },

  // 采用服务器数据（远端 seq 前进且本地无未同步改动时由 Cloud 调用，
  // 置 dirty=false 表示与服务器一致，不再触发推送避免回环）
  adopt(data, ts) {
    if (!Array.isArray(data)) return;
    this.list = data.filter(b => b && typeof b === 'object');
    this.meta = { ver: '', ts: ts, dirty: false };
    localStorage.setItem(this.KEY, JSON.stringify(this.list));
    localStorage.setItem(this.META_KEY, JSON.stringify(this.meta));
    this.yearCache = {};
  },

  add(name, solar, lunar) {
    this.list.push({ id: genId(), name: name, solar: solar, lunar: lunar });
    this.save();
    this.syncNotes(name, solar, lunar, 'add');
  },

  remove(id) {
    const b = this.list.find(x => x.id === id);
    if (b) {
      this.syncNotes(b.name, b.solar, b.lunar, 'remove');
      this.list = this.list.filter(x => x.id !== id);
      this.save();
    }
  },

  // 生日自动同步为当天事项："xxx生日🎂"，写入全部可选年份，
  // 删除生日时一并移除（避免日历上残留）
  syncNotes(name, solar, lunar, action) {
    const txt = name + '生日🎂';
    let changed = false;
    for (let y = YEAR_MIN; y <= YEAR_MAX; y++) {
      const dates = [];
      if (solar) dates.push(`${y}-${solar}`);
      if (lunar) {
        for (const ly of [y - 1, y]) {
          try {
            const s = Lunar.fromYmd(ly, lunar.m, lunar.d).getSolar();
            if (s.getYear() === y) {
              dates.push(`${y}-${pad(s.getMonth())}-${pad(s.getDay())}`);
            }
          } catch (e) { /* 该农历月无此日，跳过 */ }
        }
      }
      for (const ds of dates) {
        const list = Store.data[ds] || (Store.data[ds] = []);
        const exists = list.some(e => e.text === txt);
        if (action === 'add' && !exists) {
          list.push({ id: genId(), text: txt });
          changed = true;
        } else if (action === 'remove' && exists) {
          Store.data[ds] = list.filter(e => e.text !== txt);
          changed = true;
        }
      }
    }
    if (changed) {
      // 清理空日期并统一落盘（一次 save/bump，避免上百次写）
      for (const k of Object.keys(Store.data)) {
        if (Store.data[k].length === 0) delete Store.data[k];
      }
      Store.save();
      Store.bump();
    }
  },

  lunarMonthName(m) {
    return this.MONTH_NAMES[m - 1] || (m + '月');
  },

  lunarDayName(d) {
    return this.DAY_NAMES[d - 1] || (d + '日');
  },

  // 某阳历年的生日表：{ 'MM-DD': ['姓名', ...] }
  getByYear(y) {
    const key = String(y);
    if (this.yearCache[key]) return this.yearCache[key];
    const map = {};
    const put = (mmdd, name) => {
      if (!map[mmdd]) map[mmdd] = [];
      if (map[mmdd].indexOf(name) < 0) map[mmdd].push(name);
    };
    for (const b of this.list) {
      if (b.solar) put(b.solar, b.name);
      if (b.lunar) {
        // 农历生日覆盖阳历年 y：需查农历年 y 与 y-1（腊月生日可能落在次年 1-2 月）
        for (const ly of [y - 1, y]) {
          try {
            const solar = Lunar.fromYmd(ly, b.lunar.m, b.lunar.d).getSolar();
            if (solar.getYear() === y) {
              put(pad(solar.getMonth()) + '-' + pad(solar.getDay()), b.name);
            }
          } catch (e) { /* 该农历月无此日（如小月三十），跳过 */ }
        }
      }
    }
    this.yearCache[key] = map;
    return map;
  },

  // 某天的寿星姓名（多人用顿号连接），无则 null
  getFor(ds) {
    const y = Number(ds.slice(0, 4));
    const mmdd = ds.slice(5);
    const names = this.getByYear(y)[mmdd];
    return names ? names.join('、') : null;
  }
};

// 共享分区注册：生日列表（多端同一份，家人共用）；cal. 前缀 = 小家庭服务器命名空间
Cloud.register('cal.birthday', {
  read: () => ({ ver: Birthday.meta.ver, ts: Birthday.meta.ts, data: Birthday.list }),
  write: (data, ts) => Birthday.adopt(data, ts),
  isDirty: () => Birthday.meta.dirty === true,
  setDirty: v => {
    Birthday.meta.dirty = !!v;
    localStorage.setItem(Birthday.META_KEY, JSON.stringify(Birthday.meta));
  },
  isEmpty: d => !Array.isArray(d) || d.length === 0,
  merge: remote => Cloud.unionById(Birthday.list, remote) // 冲突时按 id 并集，见 storage.js poll
});
