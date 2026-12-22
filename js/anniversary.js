// ===== 纪念日管理模块 =====
// 数据存在 localStorage（key: calendar-anniversary-v1）：
// [ { id, name, solar: 'MM-DD', lunar: { m, d } | null } ]
// 与生日管理同构：阳历按月-日每年循环；农历通过 lunar-javascript 换算为当年阳历日期。

const Anniversary = {
  KEY: 'calendar-anniversary-v1',
  META_KEY: 'calendar-anniversary-meta-v1',
  list: [],
  // 数据版本：与 Cloud 多端共享同步使用；dirty 表示有未同步到服务器的本地改动
  meta: { ver: '', ts: 0, dirty: false },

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
    this.bump();
  },

  bump() {
    this.meta = Store.newMeta();
    this.meta.dirty = true; // 标记有未同步改动，推送成功后由 Cloud 清除
    localStorage.setItem(this.META_KEY, JSON.stringify(this.meta));
    Cloud.pushSoon();
  },

  // 采用服务器数据（由 Cloud 调用，置 dirty=false 避免回环）
  adopt(data, ts) {
    if (!Array.isArray(data)) return;
    this.list = data.filter(b => b && typeof b === 'object');
    this.meta = { ver: '', ts: ts, dirty: false };
    localStorage.setItem(this.KEY, JSON.stringify(this.list));
    localStorage.setItem(this.META_KEY, JSON.stringify(this.meta));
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

  // 纪念日自动同步为当天事项："xxx纪念日❤️"，写入全部可选年份，
  // 删除纪念日时一并移除（避免日历上残留）
  syncNotes(name, solar, lunar, action) {
    const txt = name + '纪念日❤️';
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

  // 单条的下次周年日期（供主页/其他页面复用），today = 当天零点 Date
  nextFor(b, today) {
    const y = today.getFullYear();
    if (b.solar) {
      const p = b.solar.split('-').map(Number);
      let t = new Date(y, p[0] - 1, p[1]);
      if (t < today) t = new Date(y + 1, p[0] - 1, p[1]);
      return t;
    }
    if (b.lunar) {
      for (const ly of [y, y + 1]) {
        try {
          const s = Lunar.fromYmd(ly, b.lunar.m, b.lunar.d).getSolar();
          const t = new Date(s.getYear(), s.getMonth() - 1, s.getDay());
          if (t >= today) return t;
        } catch (e) { /* 该农历月无此日（如小月三十），跳过 */ }
      }
    }
    return null;
  }
};

// 共享分区注册：纪念日列表（多端同一份，家人共用）；cal. 前缀 = 小家庭服务器命名空间
Cloud.register('cal.anniversary', {
  read: () => ({ ver: Anniversary.meta.ver, ts: Anniversary.meta.ts, data: Anniversary.list }),
  write: (data, ts) => Anniversary.adopt(data, ts),
  isDirty: () => Anniversary.meta.dirty === true,
  setDirty: v => {
    Anniversary.meta.dirty = !!v;
    localStorage.setItem(Anniversary.META_KEY, JSON.stringify(Anniversary.meta));
  },
  isEmpty: d => !Array.isArray(d) || d.length === 0,
  merge: remote => Cloud.unionById(Anniversary.list, remote) // 冲突时按 id 并集，见 storage.js poll
});
