// ===== 日期弹窗：查看 / 添加 / 修改 / 删除当天记录 =====

let modalDate = null; // 当前弹窗对应的日期字符串

function openDayModal(ds) {
  modalDate = ds;
  const [y, m, d] = ds.split('-');
  const dt = new Date(y, m - 1, d);
  document.getElementById('modalDate').textContent =
    `${y}年${m}月${d}日 星期${WEEK_CN[dt.getDay()]} ${lunarDateLabel(y, m, d)}`;
  renderEntryList();
  renderYiJi(y, m, d);
  document.getElementById('entryInput').value = '';
  document.getElementById('modalMask').hidden = false;
  document.getElementById('entryInput').focus();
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

function closeDayModal() {
  modalDate = null;
  document.getElementById('modalMask').hidden = true;
}

function renderEntryList() {
  const listEl = document.getElementById('entryList');
  const notes = Store.getDay(modalDate);
  if (notes.length === 0) {
    listEl.innerHTML = '<div class="entry-none">当天暂无记录</div>';
    return;
  }
  listEl.innerHTML = notes.map((n, i) =>
    `<div class="entry-item" data-id="${n.id}">` +
    `<span class="e-idx">${i + 1}.</span>` +
    `<span class="e-text">${escapeHtml(n.text)}</span>` +
    `<span class="e-ops">` +
    `<button class="e-edit" title="修改">✎</button>` +
    `<button class="e-del" title="删除">✕</button>` +
    `</span></div>`).join('');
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
    Store.addEntry(modalDate, text);
    input.value = '';
    renderEntryList();
    refresh();
  }
  document.getElementById('entryAddBtn').addEventListener('click', addFromInput);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') addFromInput();
  });

  const listEl = document.getElementById('entryList');

  // 删除
  listEl.addEventListener('click', e => {
    const item = e.target.closest('.entry-item');
    if (!item) return;
    const id = item.dataset.id;
    if (e.target.classList.contains('e-del')) {
      Store.removeEntry(modalDate, id);
      renderEntryList();
      refresh();
    }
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

// ===== 生日管理弹窗 =====
function bindBirthdayModal() {
  const mask = document.getElementById('birthdayMask');
  const nameIpt = document.getElementById('bdName');
  const solarIpt = document.getElementById('bdSolar');
  const monthSel = document.getElementById('bdLunarMonth');
  const daySel = document.getElementById('bdLunarDay');

  // 农历月/日下拉选项
  monthSel.add(new Option('农历月', ''));
  for (let m = 1; m <= 12; m++) {
    monthSel.add(new Option(Birthday.lunarMonthName(m), m));
  }
  daySel.add(new Option('农历日', ''));
  for (let d = 1; d <= 30; d++) {
    daySel.add(new Option(Birthday.lunarDayName(d), d));
  }

  document.getElementById('birthdayBtn').addEventListener('click', () => {
    renderBirthdayList();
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

  const showStatus = () => {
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
