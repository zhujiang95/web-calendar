// ===== 数据存储层：localStorage + 数据版本号 + 备份导出/导入 =====
const Store = {
  KEY: 'calendar-notes-v1',
  META_KEY: 'calendar-meta-v1',
  // 数据结构：{ 'YYYY-MM-DD': [ { id, text } ] }
  data: {},
  // 数据版本：每次增删改都会刷新，用于标识数据新旧
  meta: { ver: '', ts: 0 },

  init() {
    try {
      this.data = JSON.parse(localStorage.getItem(this.KEY)) || {};
    } catch (e) {
      this.data = {};
    }
    try {
      this.meta = JSON.parse(localStorage.getItem(this.META_KEY)) || { ver: '', ts: 0 };
    } catch (e) {
      this.meta = { ver: '', ts: 0 };
    }
    if (!this.meta.ver) this.bump();
  },

  // 生成版本号：v + 日期时间 + 4 位随机后缀，如 v20261215093500a1b2
  genVer() {
    const n = new Date();
    const p = x => String(x).padStart(2, '0');
    const rand = Math.random().toString(36).slice(2, 6);
    return `v${n.getFullYear()}${p(n.getMonth() + 1)}${p(n.getDate())}` +
      `${p(n.getHours())}${p(n.getMinutes())}${p(n.getSeconds())}${rand}`;
  },

  bump() {
    this.meta = { ver: this.genVer(), ts: Date.now() };
    localStorage.setItem(this.META_KEY, JSON.stringify(this.meta));
  },

  save() {
    localStorage.setItem(this.KEY, JSON.stringify(this.data));
  },

  getDay(dateStr) {
    return this.data[dateStr] || [];
  },

  addEntry(dateStr, text) {
    if (!this.data[dateStr]) this.data[dateStr] = [];
    this.data[dateStr].push({ id: genId(), text: text });
    this.save();
    this.bump();
  },

  updateEntry(dateStr, id, text) {
    const list = this.data[dateStr] || [];
    const item = list.find(e => e.id === id);
    if (item) {
      item.text = text;
      this.save();
      this.bump();
    }
  },

  removeEntry(dateStr, id) {
    if (!this.data[dateStr]) return;
    this.data[dateStr] = this.data[dateStr].filter(e => e.id !== id);
    if (this.data[dateStr].length === 0) delete this.data[dateStr];
    this.save();
    this.bump();
  },

  // 导出备份。APK 内通过 AndroidBridge 直接写入应用目录 bak/ 文件夹；
  // 浏览器环境无文件系统权限，回退为浏览器下载。
  // 文件名：日期_版本号.json
  export() {
    const payload = {
      app: 'web-calendar',
      ver: this.meta.ver,
      ts: this.meta.ts,
      data: this.data
    };
    const json = JSON.stringify(payload, null, 2);
    const now = new Date();
    const p = x => String(x).padStart(2, '0');
    const datePart = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`;
    const name = `${datePart}_${this.meta.ver}.json`;

    if (window.AndroidBridge && window.AndroidBridge.saveBackup) {
      const result = window.AndroidBridge.saveBackup(json, name);
      alert('备份已保存：' + result);
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    alert('已发起下载：' + name +
      '\n网页没有服务器写盘权限，文件保存在浏览器的下载目录。' +
      '\n按 Ctrl+J 可打开下载列表查看位置。');
  },

  // 导入备份（覆盖当前数据）。兼容两种格式：
  // 新格式 { ver, ts, data }；旧格式（纯 { 'YYYY-MM-DD': [...] } 映射）
  import(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch (e) {
      return false;
    }
    let data;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
        parsed.data && typeof parsed.data === 'object' && parsed.ver) {
      data = parsed.data; // 新格式
    } else {
      data = parsed;      // 旧格式
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    for (const key of Object.keys(data)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !Array.isArray(data[key])) return false;
    }
    this.data = data;
    this.save();
    this.bump();
    return true;
  }
};

function genId() {
  return Date.now() + '-' + Math.random().toString(36).slice(2, 8);
}
