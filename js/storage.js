// ===== 数据存储层：localStorage + 数据版本号 + 备份导出/导入 + 多端共享同步引擎 =====
const DAY_PHOTO_MAX = 5; // 每个日期最多存储的照片数（当天所有事项合计）

// 过滤照片数组：仅接受 data:image/ 开头的 dataURL（压缩后的 JPEG），并按剩余额度截断
function sanitizePhotos(photos, remain) {
  if (!Array.isArray(photos)) return [];
  const ok = photos.filter(x => typeof x === 'string' && x.indexOf('data:image/') === 0);
  return ok.slice(0, Math.max(0, remain));
}

const Store = {
  KEY: 'calendar-notes-v1',
  META_KEY: 'calendar-meta-v1',
  // 数据结构：{ 'YYYY-MM-DD': [ { id, text, photos: [dataURL] } ] }（photos 可选）
  data: {},
  // 数据版本：每次增删改都会刷新；dirty 表示有未同步到服务器的本地改动
  meta: { ver: '', ts: 0, dirty: false },

  init() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.KEY));
      // 结构防御：记事必须是日期键对象，数组等非法结构（旧格式脏数据）一律丢弃
      this.data = (saved && typeof saved === 'object' && !Array.isArray(saved)) ? saved : {};
    } catch (e) {
      this.data = {};
    }
    try {
      this.meta = JSON.parse(localStorage.getItem(this.META_KEY)) || null;
    } catch (e) {
      this.meta = null;
    }
    if (!this.meta) this.meta = { ver: '', ts: 0, dirty: false };
    if (this.meta.dirty === undefined) this.meta.dirty = false; // 旧版 meta 补字段
    if (!this.meta.ver) {
      // 首次初始化只生成本地版本号：不标脏、不推送，
      // 否则新设备会把空数据推上服务器、清掉其他端共享的记事
      this.meta = this.newMeta();
      localStorage.setItem(this.META_KEY, JSON.stringify(this.meta));
    }
  },

  // 生成版本号：v + 日期时间 + 4 位随机后缀，如 v20261215093500a1b2
  genVer() {
    const n = new Date();
    const p = x => String(x).padStart(2, '0');
    const rand = Math.random().toString(36).slice(2, 6);
    return `v${n.getFullYear()}${p(n.getMonth() + 1)}${p(n.getDate())}` +
      `${p(n.getHours())}${p(n.getMinutes())}${p(n.getSeconds())}${rand}`;
  },

  newMeta() {
    return { ver: this.genVer(), ts: Date.now() };
  },

  // 各共享分区通用的本地版本读取（经期/生日模块用）
  readMeta(key) {
    try {
      const m = JSON.parse(localStorage.getItem(key));
      if (m && typeof m.ts === 'number') {
        if (m.dirty === undefined) m.dirty = false; // 旧版 meta 补字段
        return m;
      }
    } catch (e) { /* 忽略损坏数据 */ }
    return { ver: '', ts: 0, dirty: false };
  },

  bump() {
    this.meta = this.newMeta();
    this.meta.dirty = true; // 标记有未同步改动，推送成功后由 Cloud 清除
    localStorage.setItem(this.META_KEY, JSON.stringify(this.meta));
    Cloud.pushSoon(); // 多端共享：改动后推送（防抖合并）
  },

  save() {
    localStorage.setItem(this.KEY, JSON.stringify(this.data));
  },

  getDay(dateStr) {
    return this.data[dateStr] || [];
  },

  // 当天已有照片总数（所有事项合计）
  dayPhotoCount(dateStr) {
    return this.getDay(dateStr).reduce((n, e) => n + (e.photos ? e.photos.length : 0), 0);
  },

  addEntry(dateStr, text, photos) {
    if (!this.data[dateStr]) this.data[dateStr] = [];
    const entry = { id: genId(), text: text };
    const ps = sanitizePhotos(photos, DAY_PHOTO_MAX - this.dayPhotoCount(dateStr));
    if (ps.length) entry.photos = ps;
    this.data[dateStr].push(entry);
    this.save();
    this.bump();
  },

  // 更新某事项的照片（传剩余数组；与当天其他事项合计不超过上限）
  updateEntryPhotos(dateStr, id, photos) {
    const item = this.getDay(dateStr).find(e => e.id === id);
    if (!item) return;
    const others = this.getDay(dateStr)
      .filter(e => e.id !== id)
      .reduce((n, e) => n + (e.photos ? e.photos.length : 0), 0);
    const ps = sanitizePhotos(photos, DAY_PHOTO_MAX - others);
    if (ps.length) item.photos = ps;
    else delete item.photos;
    this.save();
    this.bump();
  },

  // 防御性规范化：过滤非法/超限照片（云端拉回数据时调用，避免异常数据进 UI）
  normalizePhotos() {
    for (const ds of Object.keys(this.data)) {
      const list = this.data[ds];
      if (!Array.isArray(list)) continue;
      let remain = DAY_PHOTO_MAX;
      for (const e of list) {
        if (!e || !Array.isArray(e.photos)) continue;
        const ps = sanitizePhotos(e.photos, remain);
        remain -= ps.length;
        if (ps.length) e.photos = ps;
        else delete e.photos;
      }
    }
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
  // sections 可选：{ period, birthday, anniversary }（app.js 传入），新版备份附带全部共享数据
  export(sections) {
    const payload = {
      app: 'web-calendar',
      ver: this.meta.ver,
      ts: this.meta.ts,
      data: this.data
    };
    if (sections) payload.sections = sections;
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

  // 导入备份（覆盖当前数据）。兼容三种格式：
  // 1) { ver, ts, data }：新格式；2) 纯 { 'YYYY-MM-DD': [...] }：旧格式；
  // 3) { ver, ts, data, sections: { period, birthday } }：含经期/生日的完整备份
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
    // 恢复共享分区（旧备份没有 sections 字段则跳过）；
    // markDirty 使其推送服务器，否则下一轮轮询会被服务器旧数据覆盖
    if (parsed && parsed.sections && typeof parsed.sections === 'object') {
      if (parsed.sections.period && typeof parsed.sections.period === 'object') {
        Period.adopt(parsed.sections.period, Date.now());
        Cloud.markDirty('cal.period');
      }
      if (Array.isArray(parsed.sections.birthday)) {
        Birthday.adopt(parsed.sections.birthday, Date.now());
        Cloud.markDirty('cal.birthday');
      }
      if (Array.isArray(parsed.sections.anniversary)) {
        Anniversary.adopt(parsed.sections.anniversary, Date.now());
        Cloud.markDirty('cal.anniversary');
      }
    }
    this.data = data;
    this.save();
    this.bump(); // bump 内部触发整包推送（含刚恢复的分区）
    return true;
  }
};

// ===== 多端共享同步引擎 =====
// 数据按"分区"（notes 记事 / period 经期设置 / birthday 生日）与服务器 /api/data
// 同步。版本号由服务器分配（单调递增 seq），与本机时钟无关——设备时间快慢
// 都不会导致数据被误判覆盖。本地改动以 dirty 标记，推送成功后清除；
// 远端 seq 前进且本地无未同步改动时采纳远端。任一端修改其他端约 15 秒内
// （或聚焦窗口时）可见。无服务端的环境（APK、纯静态托管）fetch 失败自动
// 回退 localStorage，行为与旧版一致。
const Cloud = {
  state: { on: false, last: {}, pushTimer: null },
  SERVER_KEY: 'calendar-server-v1', // 独立运行时的服务器地址（localStorage 持久化），空 = 相对路径本机模式
  parts: {},      // 分区注册表：name -> { read, write, isDirty, setDirty, isEmpty, merge? }（merge：冲突并集合并，见 poll）
  onChange: null, // 任一分区被远端更新后的回调（app.js 指向 refresh）

  // 集成模式：被「小家庭」宿主加载时（../../js/host.js 提供 window.XJ），
  // 服务器地址统一存宿主配置（xj_server），模块内不再单独配置；
  // 独立运行（旧 APK / 独立 fpk 部署）时保持原 calendar-server-v1 不变。
  expectApp() {
    return window.XJ ? XJ.APP : 'web-calendar';
  },

  // 服务器地址：APK/file:// 场景配置完整地址（如 http://192.168.31.5:8080）与网页端共享；
  // 留空时请求相对路径 /api/data（网页托管在 server.py 下的默认行为，保持不变）
  getServer() {
    try {
      const key = window.XJ ? XJ.SERVER_KEY : this.SERVER_KEY;
      return (localStorage.getItem(key) || '').trim();
    } catch (e) { return ''; }
  },

  setServer(addr) {
    addr = (addr || '').trim().replace(/\/+$/, '');
    if (addr && !/^https?:\/\//i.test(addr)) addr = 'http://' + addr;
    try {
      localStorage.setItem(window.XJ ? XJ.SERVER_KEY : this.SERVER_KEY, addr);
    } catch (e) { /* 忽略 */ }
    // 重置各分区已见版本，立即按新地址重新对账
    for (const name of Object.keys(this.parts)) this.state.last[name] = 0;
    this.poll();
  },

  api() {
    const s = this.getServer();
    return (s ? s : '') + '/api/data';
  },

  // 设置页「测试连接」：拉取一次并返回 { ok, ts, err }（ts=服务器最新分区时间戳）
  test() {
    return fetch(this.api(), { cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(remote => {
        if (remote.app && remote.app !== this.expectApp()) {
          return { ok: false, err: '该地址是「' + remote.app + '」的数据服务，不能混用' };
        }
        this.state.on = true;
        const sections = remote.sections || {};
        let ts = 0;
        for (const name of Object.keys(sections)) {
          const s = sections[name];
          if (s && s.ts > ts) ts = s.ts;
        }
        return { ok: true, ts: ts };
      })
      .catch(err => ({ ok: false, err: (err && err.message) || '无法连接' }));
  },

  register(name, part) {
    this.parts[name] = part;
    this.state.last[name] = 0; // 0 = 尚未见过该分区的远端版本
  },

  // ---- 冲突合并辅助（仅注册了 merge 钩子的分区生效，见 poll） ----
  // 数组分区按 id 并集：本地条目优先（同 id 不覆盖），远端新增条目追加末尾。
  // 取舍：并发删除可能被对方端旧数据"复活"（无墓碑机制，家庭多端场景可接受）。
  unionById(localArr, remoteArr) {
    const L = Array.isArray(localArr) ? localArr : [];
    const R = Array.isArray(remoteArr) ? remoteArr : [];
    const seen = new Set();
    L.forEach(x => { if (x && x.id != null) seen.add(x.id); });
    const out = L.slice();
    R.forEach(x => {
      if (x && x.id != null && !seen.has(x.id)) { out.push(x); seen.add(x.id); }
    });
    return out;
  },

  // 日期键对象分区（cal.notes：{ 'YYYY-MM-DD': [{id,...}] }）：键并集，键内再按 id 并集
  mergeDateKeyed(localObj, remoteObj) {
    const L = (localObj && typeof localObj === 'object' && !Array.isArray(localObj)) ? localObj : {};
    const R = (remoteObj && typeof remoteObj === 'object' && !Array.isArray(remoteObj)) ? remoteObj : {};
    const out = {};
    Object.keys(L).forEach(k => { out[k] = this.unionById(L[k], R[k]); });
    Object.keys(R).forEach(k => { if (!(k in out)) out[k] = Array.isArray(R[k]) ? R[k].slice() : R[k]; });
    return out;
  },

  // 标记分区有未同步改动（备份导入恢复分区时用），等待防抖推送
  markDirty(name) {
    const part = this.parts[name];
    if (!part) return;
    part.setDirty(true);
    this.pushSoon();
  },

  // 启动接入：先拉一次；此后 15 秒轮询 + 窗口聚焦/切回标签页时拉取
  init() {
    this.poll();
    setInterval(() => this.poll(), 15000);
    window.addEventListener('focus', () => this.poll());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.poll();
    });
  },

  poll() {
    fetch(this.api(), { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('http ' + r.status))))
      .then(remote => {
        if (remote.app && remote.app !== this.expectApp()) return; // 不是本应用的数据服务
        this.state.on = true;
        // 兼容旧版服务器数据：{ ver, ts, data }（无 seq，仅记事分区）
        const sections = remote.sections ||
          (remote.data && typeof remote.data === 'object' ? { notes: remote } : null);
        if (!sections) return;
        let needPush = false;
        let changed = false;
        for (const name of Object.keys(this.parts)) {
          const part = this.parts[name];
          const sec = sections[name];
          const rseq = sec && sec.seq ? sec.seq : 0;
          const dirty = part.isDirty();
          const seen = this.state.last[name];
          const firstSeen = seen === 0;
          const localEmpty = part.isEmpty(part.read().data);
          // 无变化则跳过；但"首次接入且本地有存量"例外（需迁移上传）
          if (rseq === this.state.last[name] && !dirty && !(firstSeen && !localEmpty)) continue;
          this.state.last[name] = rseq;
          if (dirty) {
            // 远端比本机上次见过的更新：先按分区形状合并再推，避免整分区覆盖丢掉其他端的新增
            // （rseq 与上次相同说明远端没动过；未注册 merge 的分区维持整分区覆盖）
            if (sec && sec.data != null && rseq > 0 && (firstSeen || rseq !== seen) &&
                typeof part.merge === 'function') {
              const cur = part.read();
              const merged = part.merge(sec.data, cur.data);
              if (merged != null) {
                part.write(merged, cur.ts || 0, cur.ver || '');
                part.setDirty(true); // write 内部会清 dirty，重新标上等待下方推送
                changed = true;      // 合并进了远端新增，通知页面刷新
              }
            }
            needPush = true;
          } else if (rseq > 0) {
            // 远端 seq 前进而本地无未同步改动（其他端修改过 / 首次接入拉存量）：采纳
            part.write(sec.data, sec.ts || 0, sec.ver || '');
            changed = true;
          } else if (firstSeen && !localEmpty) {
            // 服务器尚无该分区数据而本地有存量（旧版升级/离线首次接入）：标记待上传
            part.setDirty(true);
            needPush = true;
          }
        }
        if (needPush) this.push();
        if (changed && this.onChange) this.onChange();
      })
      .catch(() => { /* 无服务端或网络异常：保持本地模式，等待下个周期 */ });
  },

  // 只推送有未同步改动（dirty）的分区；服务器为各分区分配新 seq 后返回
  push() {
    const sections = {};
    const names = [];
    for (const name of Object.keys(this.parts)) {
      if (!this.parts[name].isDirty()) continue;
      const s = this.parts[name].read();
      sections[name] = { ver: s.ver || '', ts: s.ts || 0, data: s.data };
      names.push(name);
    }
    if (names.length === 0) return Promise.resolve();
    return fetch(this.api(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app: this.expectApp(), sections: sections })
    }).then(r => {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(res => {
      if (!res || !res.ok) throw new Error('bad response');
      this.state.on = true;
      for (const name of names) {
        if (res.seqs && res.seqs[name]) this.state.last[name] = res.seqs[name];
        this.parts[name].setDirty(false);
      }
    }).catch(() => { /* 推送失败静默：dirty 保留，网络恢复后由轮询补推 */ });
  },

  // 改动后延迟同步，合并短时间内的连续编辑；走 poll（先拉远端对账/合并再推），防并发覆盖
  pushSoon() {
    clearTimeout(this.state.pushTimer);
    this.state.pushTimer = setTimeout(() => this.poll(), 400);
  }
};

// 记事分区注册（分区名带 cal. 前缀，与宿主小家庭服务器的命名空间约定一致；
// 经期/生日分区在各自模块文件尾部注册）
Cloud.register('cal.notes', {
  read: () => ({ ver: Store.meta.ver, ts: Store.meta.ts, data: Store.data }),
  write: (data, ts, ver) => {
    // 结构防御：记事以日期字符串为键（非数组）；数组等非法结构直接丢弃，
    // 防止旧格式脏数据进入后"新增写到数组非索引键、推送时被 stringify 丢弃"
    Store.data = (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
    Store.normalizePhotos(); // 云端数据防御：过滤非法/超限照片
    Store.meta = { ver: ver || Store.genVer(), ts: ts || 0, dirty: false };
    Store.save();
    localStorage.setItem(Store.META_KEY, JSON.stringify(Store.meta));
  },
  isDirty: () => Store.meta.dirty === true,
  setDirty: v => {
    Store.meta.dirty = !!v;
    localStorage.setItem(Store.META_KEY, JSON.stringify(Store.meta));
  },
  isEmpty: d => !d || Array.isArray(d) || Object.keys(d).length === 0,
  merge: remote => Cloud.mergeDateKeyed(Store.data, remote)
});

function genId() {
  return Date.now() + '-' + Math.random().toString(36).slice(2, 8);
}
