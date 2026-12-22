// ===== 应用入口：状态管理、视图切换、缩放、导航、备份 =====

const main = document.getElementById('main');

const state = {
  view: 'year',        // year | month | week
  year: new Date().getFullYear(),
  month: new Date().getMonth() + 1,
  weekAnchor: getMonday(new Date()),
  zoom: 100            // 年视图缩放百分比
};

const ZOOM_MIN = 50, ZOOM_MAX = 1000, ZOOM_STEP = 10;
const ZOOM_PRESETS = [50, 75, 100, 150, 200, 300, 400, 500, 750, 1000];

// ===== 渲染调度 =====
function refresh() {
  switch (state.view) {
    case 'year': renderYear(main); break;
    case 'month': renderMonth(main); break;
    case 'week': renderWeek(main); break;
  }
  updateTitle();
  applyZoom(); // 切视图时同步缩放状态（月/周视图不缩放）
  localStorage.setItem('calendar-view-state', JSON.stringify({
    view: state.view, year: state.year, month: state.month, zoom: state.zoom
  }));
}

function updateTitle() {
  const t = document.getElementById('viewTitle');
  if (state.view === 'year') {
    t.textContent = `时光日历 ${state.year}`;
  } else if (state.view === 'month') {
    t.textContent = `${state.year}年${state.month}月`;
  } else {
    const end = new Date(state.weekAnchor.getFullYear(), state.weekAnchor.getMonth(), state.weekAnchor.getDate() + 6);
    t.textContent = `${state.weekAnchor.getMonth() + 1}月${state.weekAnchor.getDate()}日 - ${end.getMonth() + 1}月${end.getDate()}日`;
  }
  // 同步年份下拉框
  document.getElementById('yearSelect').value = state.year;
  // 数据版本号
  document.getElementById('dataVer').textContent = Store.meta.ver || '';
  // 缩放控件只在年视图下显示
  document.getElementById('zoomCtrl').style.display =
    state.view === 'year' ? 'inline-flex' : 'none';
}

function getMonday(dt) {
  const d = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const diff = (d.getDay() + 6) % 7; // 周一为起点
  d.setDate(d.getDate() - diff);
  return d;
}

function changeZoom(delta) {
  setZoom(state.zoom + delta);
}

function setZoom(z) {
  state.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
  applyZoom();
  syncZoomSelect();
}

// 网页整体等比缩放：文字/角标/格子全部跟着放大，矢量渲染不模糊。
// 缩放作用在视图根元素上，滚动容器（#main）不缩放，滚动条保持贴视口底部
function applyZoom() {
  const view = main.firstElementChild;
  if (!view) return;
  if (state.view === 'year') {
    view.style.zoom = state.zoom / 100;
  } else {
    view.style.zoom = '';
  }
  syncZoomSelect();
}

// 缩放下拉框：含快捷档位，当前比例不在档位内时插入临时项
function syncZoomSelect() {
  const sel = document.getElementById('zoomPreset');
  if (!sel) return;
  sel.innerHTML = '';
  const list = ZOOM_PRESETS.slice();
  if (!list.includes(state.zoom)) list.push(state.zoom);
  list.sort((a, b) => a - b);
  for (const v of list) {
    sel.add(new Option(v + '%', v));
  }
  sel.value = String(state.zoom);
}

// ===== 事件绑定 =====
function bindEvents() {
  // 视图切换
  document.getElementById('viewSwitch').addEventListener('click', e => {
    const btn = e.target.closest('button[data-view]');
    if (!btn) return;
    state.view = btn.dataset.view;
    document.querySelectorAll('#viewSwitch button').forEach(b =>
      b.classList.toggle('active', b === btn));
    refresh();
  });

  // 前进 / 后退 / 今天
  document.getElementById('prevBtn').addEventListener('click', () => navigate(-1));
  document.getElementById('nextBtn').addEventListener('click', () => navigate(1));
  document.getElementById('todayBtn').addEventListener('click', () => {
    const now = new Date();
    state.year = now.getFullYear();
    state.month = now.getMonth() + 1;
    state.weekAnchor = getMonday(now);
    refresh();
  });

  // 年份下拉框：切换后各视图跟随
  document.getElementById('yearSelect').addEventListener('change', e => {
    const y = Number(e.target.value);
    if (y < YEAR_MIN || y > YEAR_MAX) return;
    state.year = y;
    if (state.view === 'week') {
      // 周视图：锚点跳到该年"今天对应月日"所在周（2/29 等不存在时自动顺延）
      const now = new Date();
      state.weekAnchor = getMonday(new Date(y, now.getMonth(), now.getDate()));
    }
    refresh();
  });

  // 缩放：± 微调 + 下拉快捷档位
  document.getElementById('zoomIn').addEventListener('click', () => changeZoom(ZOOM_STEP));
  document.getElementById('zoomOut').addEventListener('click', () => changeZoom(-ZOOM_STEP));
  document.getElementById('zoomPreset').addEventListener('change', e => {
    setZoom(Number(e.target.value));
  });

  // 年视图：Ctrl + 滚轮缩放
  main.addEventListener('wheel', e => {
    if (state.view !== 'year' || !e.ctrlKey) return;
    e.preventDefault();
    changeZoom(e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP);
  }, { passive: false });

  // 年视图：触屏双指捏合缩放（APK 触屏操作）
  let pinchDist = 0;
  const touchDist = t => {
    const dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY;
    return Math.hypot(dx, dy);
  };
  main.addEventListener('touchstart', e => {
    if (state.view === 'year' && e.touches.length === 2) {
      pinchDist = touchDist(e.touches);
    }
  }, { passive: true });
  main.addEventListener('touchmove', e => {
    if (state.view !== 'year' || e.touches.length !== 2 || pinchDist <= 0) return;
    e.preventDefault(); // 阻止页面原生缩放/滚动干扰
    const d = touchDist(e.touches);
    const ratio = d / pinchDist;
    if (Math.abs(ratio - 1) > 0.05) {
      setZoom(Math.round(state.zoom * ratio / 5) * 5);
      pinchDist = d;
    }
  }, { passive: false });
  main.addEventListener('touchend', () => { pinchDist = 0; });

  // 日期点击 → 弹窗；月头点击 → 跳转月视图
  main.addEventListener('click', e => {
    const head = e.target.closest('.month-head');
    if (head) {
      state.view = 'month';
      state.month = Number(head.dataset.jump);
      syncViewSwitch();
      refresh();
      return;
    }
    const cell = e.target.closest('.day-cell[data-date], .week-col[data-date]');
    if (cell) openDayModal(cell.dataset.date);
  });

  // 备份导出 / 导入 / 打印 PDF
  document.getElementById('exportBtn').addEventListener('click',
    () => Store.export({ period: Period.settings, birthday: Birthday.list, anniversary: Anniversary.list })); // 备份含全部共享数据
  document.getElementById('printBtn').addEventListener('click', exportYearPdf);
  const fileInput = document.getElementById('importFile');
  document.getElementById('importBtn').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (Store.import(reader.result)) {
        alert('导入成功');
        refresh();
      } else {
        alert('导入失败：文件格式不正确');
      }
    };
    reader.readAsText(file);
    fileInput.value = '';
  });
}

function navigate(dir) {
  if (state.view === 'year') {
    state.year = Math.min(YEAR_MAX, Math.max(YEAR_MIN, state.year + dir));
  } else if (state.view === 'month') {
    let m = state.month + dir, y = state.year;
    if (m < 1) { m = 12; y--; }
    if (m > 12) { m = 1; y++; }
    // 年份边界内钳制
    if (y >= YEAR_MIN && y <= YEAR_MAX) {
      state.year = y;
      state.month = m;
    }
  } else {
    const d = state.weekAnchor;
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + dir * 7);
    // 周视图限制在可选年份范围内
    if (next.getFullYear() >= YEAR_MIN && next.getFullYear() <= YEAR_MAX) {
      state.weekAnchor = next;
    }
  }
  refresh();
}

function syncViewSwitch() {
  document.querySelectorAll('#viewSwitch button').forEach(b =>
    b.classList.toggle('active', b.dataset.view === state.view));
}

// ===== 启动 =====
Store.init();
Cloud.onChange = refresh; // 多端共享：服务器任一分区数据更新时重渲染
Cloud.init();
Period.init();
Birthday.init();
Anniversary.init();
// 宿主小家庭环境（../../js/host.js 提供的 window.XJ）才显示「返回主页」按钮
if (typeof window.XJ !== 'undefined') {
  const homeBtn = document.getElementById('homeBtn');
  homeBtn.style.display = '';
  homeBtn.addEventListener('click', () => { location.href = '../../index.html'; });
}
bindModalEvents();
bindPhotoViewer();
bindPeriodModal();
bindBirthdayModal();
bindSyncModal();
bindEvents();

// 填充年份下拉框（2023-2123 固定 100 年），选项带干支年+生肖，如"2026（丙午年<马>）"
const yearSelect = document.getElementById('yearSelect');
for (let y = YEAR_MIN; y <= YEAR_MAX; y++) {
  const p = lunarYearParts(y);
  const text = p ? `${y}（${p.gz}年<${p.sx}>）` : String(y);
  yearSelect.add(new Option(text, y));
}

// 恢复上次浏览位置（不恢复周锚点，简单回到今天所在周期）
try {
  const saved = JSON.parse(localStorage.getItem('calendar-view-state'));
  if (saved) {
    state.view = saved.view || 'year';
    state.year = Math.min(YEAR_MAX, Math.max(YEAR_MIN, saved.year || state.year));
    state.month = saved.month || state.month;
    state.zoom = saved.zoom || 100;
  }
} catch (e) { /* 忽略损坏的本地状态 */ }

applyZoom();
syncViewSwitch();
refresh();
