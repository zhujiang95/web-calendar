// ===== 日期弹窗：查看 / 添加 / 修改 / 删除当天记录 =====

let modalDate = null; // 当前弹窗对应的日期字符串
let pendingPhotos = []; // 新增事项待提交的照片草稿（dataURL，受每日上限约束）

function openDayModal(ds) {
  modalDate = ds;
  const [y, m, d] = ds.split('-');
  const dt = new Date(y, m - 1, d);
  document.getElementById('modalDate').textContent =
    `${y}年${m}月${d}日 星期${WEEK_CN[dt.getDay()]} ${lunarDateLabel(y, m, d)}`;
  pendingPhotos = [];
  renderPhotoDraft();
  renderEntryList();
  renderYiJi(y, m, d);
  document.getElementById('entryInput').value = '';
  document.getElementById('modalMask').hidden = false;
  document.getElementById('entryInput').focus();
}

function closeDayModal() {
  modalDate = null;
  pendingPhotos = [];
  renderPhotoDraft();
  document.getElementById('modalMask').hidden = true;
}

// ===== 照片：压缩 + 草稿预览 + 放大查看 =====
// 参考 mini-family：前端 canvas 压缩为 dataURL 直接随数据存储与同步。
// 日历照片保留原比例（不裁方），长边缩到 480px、JPEG 质量 0.75，单张约 20~60KB。
function compressPhoto(file, cb) {
  const fr = new FileReader();
  fr.onload = () => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) { alert('无法读取该图片'); return; }
      const scale = Math.min(1, 480 / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; // 透明 PNG 转 JPEG 需垫白底
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      cb(c.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = () => alert('照片解析失败，请换一张试试');
    img.src = fr.result;
  };
  fr.onerror = () => alert('照片读取失败');
  fr.readAsDataURL(file);
}

function renderPhotoDraft() {
  const bar = document.getElementById('photoDraft');
  if (!bar) return;
  if (pendingPhotos.length === 0) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  const used = Store.dayPhotoCount(modalDate) + pendingPhotos.length;
  bar.hidden = false;
  bar.innerHTML =
    pendingPhotos.map((src, i) =>
      `<span class="p-thumb"><img src="${src}" alt="待添加照片${i + 1}">` +
      `<button class="p-del" data-draft-del="${i}" title="移除">✕</button></span>`).join('') +
    `<span class="p-count">${pendingPhotos.length}张 · 今天${used}/${DAY_PHOTO_MAX}</span>`;
}

function openPhotoViewer(src) {
  document.getElementById('photoBig').src = src;
  document.getElementById('photoMask').hidden = false;
}

function bindPhotoViewer() {
  const mask = document.getElementById('photoMask');
  mask.addEventListener('click', () => {
    mask.hidden = true;
    setTimeout(() => { document.getElementById('photoBig').src = ''; }, 200);
  });
}

// 黄历宜/忌（竖排，参考纸历样式）
function renderYiJi(y, m, d) {
  const el = document.getElementById('yiJi');
  const data = yiJiData(y, m, d);
  if (!data) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.innerHTML =
    `<div class="yj-col"><span class="yj-tag yi">宜</span>` +
    `<div class="yj-list yi-txt">${data.yi.join('　')}</div></div>` +
    `<div class="yj-col"><span class="yj-tag ji">忌</span>` +
    `<div class="yj-list ji-txt">${data.ji.join('　')}</div></div>`;
}

function renderEntryList() {
  const listEl = document.getElementById('entryList');
  const notes = Store.getDay(modalDate);
  if (notes.length === 0) {
    listEl.innerHTML = '<div class="entry-none">当天暂无记录</div>';
    return;
  }
  listEl.innerHTML = notes.map((n, i) => {
    const photos = n.photos || [];
    const imgs = photos.map((src, k) =>
      `<span class="p-thumb"><img src="${src}" data-view="${i}-${k}" alt="照片${k + 1}">` +
      `<button class="p-del" data-photo-del="${i}-${k}" title="删除照片">✕</button></span>`).join('');
    return `<div class="entry-item" data-id="${n.id}">` +
      `<span class="e-idx">${i + 1}.</span>` +
      `<span class="e-text">${escapeHtml(n.text)}</span>` +
      `<span class="e-ops">` +
      `<button class="e-edit" title="修改">✎</button>` +
      `<button class="e-del" title="删除">✕</button>` +
      `</span>` +
      (photos.length ? `<span class="e-photos">${imgs}</span>` : '') +
      `</div>`;
  }).join('');
}

// ===== 弹窗事件绑定（只绑一次） =====
function bindModalEvents() {
  const mask = document.getElementById('modalMask');
  const input = document.getElementById('entryInput');

  document.getElementById('modalClose').addEventListener('click', closeDayModal);
  mask.addEventListener('click', e => {
    if (e.target === mask) closeDayModal();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !mask.hidden) closeDayModal();
  });

  function addFromInput() {
    const text = input.value.trim();
    if (!text || !modalDate) return;
    Store.addEntry(modalDate, text, pendingPhotos);
    pendingPhotos = [];
    renderPhotoDraft();
    input.value = '';
    renderEntryList();
    refresh();
  }
  document.getElementById('entryAddBtn').addEventListener('click', addFromInput);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') addFromInput();
  });

  // ===== 照片：选择文件 → 压缩 → 草稿预览（每日上限 DAY_PHOTO_MAX 张）=====
  const fileIpt = document.getElementById('entryPhotoFile');
  document.getElementById('entryPhotoBtn').addEventListener('click', () => {
    fileIpt.click();
  });
  fileIpt.addEventListener('change', () => {
    const files = Array.from(fileIpt.files || []);
    // 立即清空：防重复 change 重复入草稿，同时允许再次选择同一文件
    fileIpt.value = '';
    if (files.length === 0 || !modalDate) return;
    const remain = DAY_PHOTO_MAX - Store.dayPhotoCount(modalDate) - pendingPhotos.length;
    if (remain <= 0) {
      alert('每天最多 ' + DAY_PHOTO_MAX + ' 张照片，今天已满。可先删除部分照片再添加。');
      return;
    }
    const take = files.slice(0, remain);
    if (files.length > remain) {
      alert('每天最多 ' + DAY_PHOTO_MAX + ' 张照片，本次只保留前 ' + remain + ' 张。');
    }
    const results = [];
    let loaded = 0;
    take.forEach((f, idx) => compressPhoto(f, url => {
      results[idx] = url;
      if (++loaded === take.length) {
        pendingPhotos = pendingPhotos.concat(results);
        renderPhotoDraft();
      }
    }));
  });

  const listEl = document.getElementById('entryList');

  // 删除整条 / 删除单张照片 / 放大查看（事件委托）
  listEl.addEventListener('click', e => {
    const item = e.target.closest('.entry-item');
    const id = item ? item.dataset.id : null;

    if (e.target.classList.contains('e-del')) {
      Store.removeEntry(modalDate, id);
      renderEntryList();
      refresh();
      return;
    }

    if (e.target.dataset.photoDel !== undefined) {
      const [i, k] = e.target.dataset.photoDel.split('-').map(Number);
      const entry = Store.getDay(modalDate)[i];
      if (entry && entry.photos && entry.photos[k]) {
        const remainPhotos = entry.photos.slice(0, k).concat(entry.photos.slice(k + 1));
        Store.updateEntryPhotos(modalDate, entry.id, remainPhotos);
        renderEntryList();
        refresh();
      }
      return;
    }

    if (e.target.dataset.view !== undefined) {
      const [i, k] = e.target.dataset.view.split('-').map(Number);
      const entry = Store.getDay(modalDate)[i];
      if (entry && entry.photos && entry.photos[k]) openPhotoViewer(entry.photos[k]);
    }
  });

  // 草稿区：移除待提交照片
  document.getElementById('photoDraft').addEventListener('click', e => {
    if (e.target.dataset.draftDel === undefined) return;
    pendingPhotos.splice(Number(e.target.dataset.draftDel), 1);
    renderPhotoDraft();
  });

  // 修改：行内编辑，回车或失焦保存
  listEl.addEventListener('click', e => {
    if (!e.target.classList.contains('e-edit')) return;
    const item = e.target.closest('.entry-item');
    const id = item.dataset.id;
    const old = Store.getDay(modalDate).find(n => n.id === id).text;
    const span = item.querySelector('.e-text');
    span.innerHTML = `<input class="e-input" value="${escapeHtml(old)}">`;
    const ipt = span.querySelector('.e-input');
    ipt.focus();
    ipt.setSelectionRange(ipt.value.length, ipt.value.length);

    const save = () => {
      const text = ipt.value.trim();
      if (text && text !== old) {
        Store.updateEntry(modalDate, id, text);
        refresh();
      }
      renderEntryList();
    };
    ipt.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') ipt.blur();
    });
    ipt.addEventListener('blur', save, { once: true });
  });
}

// ===== 经期设置弹窗 =====
function bindPeriodModal() {
  const mask = document.getElementById('periodMask');
  const startIpt = document.getElementById('periodStart');
  const lenIpt = document.getElementById('periodLen');
  const gapIpt = document.getElementById('periodGap');

  document.getElementById('periodBtn').addEventListener('click', () => {
    const st = Period.settings;
    startIpt.value = st.start || '';
    lenIpt.value = st.periodDays || 5;
    gapIpt.value = st.cycleDays || 28;
    mask.hidden = false;
  });
  document.getElementById('periodClose').addEventListener('click', () => { mask.hidden = true; });
  mask.addEventListener('click', e => {
    if (e.target === mask) mask.hidden = true;
  });

  document.getElementById('periodSave').addEventListener('click', () => {
    if (!startIpt.value) {
      alert('请先选择最近一次经期的开始日期');
      return;
    }
    Period.set(startIpt.value, Number(lenIpt.value), Number(gapIpt.value));
    mask.hidden = true;
    refresh();
  });
  document.getElementById('periodClear').addEventListener('click', () => {
    Period.clear();
    mask.hidden = true;
    refresh();
  });
}

// ===== 生日/纪念日管理弹窗（双 tab） =====
function bindBirthdayModal() {
  const mask = document.getElementById('birthdayMask');
  const nameIpt = document.getElementById('bdName');
  const solarIpt = document.getElementById('bdSolar');
  const monthSel = document.getElementById('bdLunarMonth');
  const daySel = document.getElementById('bdLunarDay');
  const annivNameIpt = document.getElementById('annivName');
  const annivSolarIpt = document.getElementById('annivSolar');
  const annivMonthSel = document.getElementById('annivLunarMonth');
  const annivDaySel = document.getElementById('annivLunarDay');

  // 农历月/日下拉选项（生日、纪念日各自一组）
  [[monthSel, daySel], [annivMonthSel, annivDaySel]].forEach(([ms, ds]) => {
    ms.add(new Option('农历月', ''));
    for (let m = 1; m <= 12; m++) {
      ms.add(new Option(Birthday.lunarMonthName(m), m));
    }
    ds.add(new Option('农历日', ''));
    for (let d = 1; d <= 30; d++) {
      ds.add(new Option(Birthday.lunarDayName(d), d));
    }
  });

  // tab 切换
  const tabB = document.getElementById('tabBirthday');
  const tabA = document.getElementById('tabAnniv');
  const bodyB = document.getElementById('birthdayTab');
  const bodyA = document.getElementById('annivTab');
  function switchTab(showBirthday) {
    tabB.classList.toggle('on', showBirthday);
    tabA.classList.toggle('on', !showBirthday);
    bodyB.hidden = !showBirthday;
    bodyA.hidden = showBirthday;
  }
  tabB.addEventListener('click', () => switchTab(true));
  tabA.addEventListener('click', () => switchTab(false));

  document.getElementById('birthdayBtn').addEventListener('click', () => {
    renderBirthdayList();
    renderAnniversaryList();
    mask.hidden = false;
  });
  document.getElementById('birthdayClose').addEventListener('click', () => { mask.hidden = true; });
  mask.addEventListener('click', e => {
    if (e.target === mask) mask.hidden = true;
  });

  document.getElementById('birthdayAddBtn').addEventListener('click', () => {
    const name = nameIpt.value.trim();
    if (!name) {
      alert('请填写寿星姓名');
      return;
    }
    const solar = solarIpt.value ? solarIpt.value.slice(5) : null; // 只取 MM-DD，每年循环
    const lunar = monthSel.value && daySel.value
      ? { m: Number(monthSel.value), d: Number(daySel.value) } : null;
    if (!solar && !lunar) {
      alert('阳历生日和农历生日至少填一项');
      return;
    }
    Birthday.add(name, solar, lunar);
    nameIpt.value = '';
    solarIpt.value = '';
    monthSel.value = '';
    daySel.value = '';
    renderBirthdayList();
    refresh();
  });

  // 删除（事件委托，只绑一次）
  document.getElementById('birthdayList').addEventListener('click', e => {
    if (!e.target.classList.contains('b-del')) return;
    const item = e.target.closest('.entry-item');
    Birthday.remove(item.dataset.id);
    renderBirthdayList();
    refresh();
  });

  // ---- 纪念日 ----
  document.getElementById('annivAddBtn').addEventListener('click', () => {
    const name = annivNameIpt.value.trim();
    if (!name) {
      alert('请填写纪念日名称');
      return;
    }
    const solar = annivSolarIpt.value ? annivSolarIpt.value.slice(5) : null; // 只取 MM-DD，每年循环
    const lunar = annivMonthSel.value && annivDaySel.value
      ? { m: Number(annivMonthSel.value), d: Number(annivDaySel.value) } : null;
    if (!solar && !lunar) {
      alert('阳历日期和农历日期至少填一项');
      return;
    }
    Anniversary.add(name, solar, lunar);
    annivNameIpt.value = '';
    annivSolarIpt.value = '';
    annivMonthSel.value = '';
    annivDaySel.value = '';
    renderAnniversaryList();
    refresh();
  });

  document.getElementById('annivList').addEventListener('click', e => {
    if (!e.target.classList.contains('b-del')) return;
    const item = e.target.closest('.entry-item');
    Anniversary.remove(item.dataset.id);
    renderAnniversaryList();
    refresh();
  });
}

function renderAnniversaryList() {
  const el = document.getElementById('annivList');
  if (Anniversary.list.length === 0) {
    el.innerHTML = '<div class="entry-none">还没有录入纪念日</div>';
    return;
  }
  el.innerHTML = Anniversary.list.map(b => {
    const parts = [];
    if (b.solar) {
      const [mm, dd] = b.solar.split('-');
      parts.push(`阳历${Number(mm)}月${Number(dd)}日`);
    }
    if (b.lunar) {
      parts.push(`农历${Birthday.lunarMonthName(b.lunar.m)}${Birthday.lunarDayName(b.lunar.d)}`);
    }
    return `<div class="entry-item" data-id="${b.id}">` +
      `<span class="e-text">${escapeHtml(b.name)}（${parts.join(' / ')}）</span>` +
      `<span class="e-ops"><button class="b-del" title="删除">✕</button></span></div>`;
  }).join('');
}

function renderBirthdayList() {
  const el = document.getElementById('birthdayList');
  if (Birthday.list.length === 0) {
    el.innerHTML = '<div class="entry-none">还没有录入生日</div>';
    return;
  }
  el.innerHTML = Birthday.list.map(b => {
    const parts = [];
    if (b.solar) {
      const [mm, dd] = b.solar.split('-');
      parts.push(`阳历${Number(mm)}月${Number(dd)}日`);
    }
    if (b.lunar) {
      parts.push(`农历${Birthday.lunarMonthName(b.lunar.m)}${Birthday.lunarDayName(b.lunar.d)}`);
    }
    return `<div class="entry-item" data-id="${b.id}">` +
      `<span class="e-text">${escapeHtml(b.name)}（${parts.join(' / ')}）</span>` +
      `<span class="e-ops"><button class="b-del" title="删除">✕</button></span></div>`;
  }).join('');
}

// ===== 数据同步设置弹窗 =====
function bindSyncModal() {
  const mask = document.getElementById('syncMask');
  const ipt = document.getElementById('syncServer');
  const status = document.getElementById('syncStatus');
  // 集成模式（小家庭宿主加载）：服务器地址由小家庭统一管理，隐藏配置区只读展示状态。
  // 注意用 style.display 而非 hidden 属性——.form-row/.form-ops 的 CSS display:flex 会覆盖 hidden。
  const hosted = !!window.XJ;
  if (hosted) {
    document.querySelectorAll('#syncMask .form-row, #syncMask .form-ops').forEach(el => { el.style.display = 'none'; });
    document.querySelectorAll('#syncMask .form-tip:not(#syncStatus)').forEach(el => { el.style.display = 'none'; });
  }

  const showStatus = () => {
    if (hosted) {
      status.textContent = Cloud.state.on
        ? '数据由「小家庭」统一管理，当前已连接，正常同步中'
        : '数据由「小家庭」统一管理（尚未连通，将在小家庭配置服务器后自动同步）';
      return;
    }
    if (Cloud.state.on) {
      // 同源托管（NAS 网页版地址留空走相对路径）也算已连接
      status.textContent = '当前：已连接 ' + (Cloud.getServer() ? Cloud.getServer() : '（同源数据服务）') + '，正常同步中';
    } else if (!Cloud.getServer()) {
      status.textContent = '当前：本机模式（数据仅保存在此设备）';
    } else {
      status.textContent = '当前：' + Cloud.getServer() + '（尚未连通，将自动重试）';
    }
  };

  document.getElementById('syncBtn').addEventListener('click', () => {
    ipt.value = Cloud.getServer();
    showStatus();
    mask.hidden = false;
  });
  document.getElementById('syncClose').addEventListener('click', () => { mask.hidden = true; });
  mask.addEventListener('click', e => {
    if (e.target === mask) mask.hidden = true;
  });

  if (!hosted) {
    document.getElementById('syncSave').addEventListener('click', () => {
      Cloud.setServer(ipt.value);
      mask.hidden = true;
      refresh();
      alert(Cloud.getServer()
        ? '服务器地址已保存，开始与 ' + Cloud.getServer() + ' 同步。\n服务器较新的数据会覆盖本机，本机较新的修改会自动上传。'
        : '已切换为本机模式，数据仅保存在此设备。');
    });

    document.getElementById('syncTest').addEventListener('click', () => {
      status.textContent = '正在连接…';
      Cloud.test().then(res => {
        status.textContent = res.ok
          ? ('✓ 连接成功' + (res.ts ? '，服务器已有数据' : '（服务器暂无数据）'))
          : ('✕ 连接失败：' + res.err);
      });
    });
  }
}
