// ===== 年度视图导出高清 PDF（打印用） =====
// 依赖 js/lib/html2canvas.min.js + js/lib/jspdf.umd.min.js
// 保存方式与备份导出一致：APK 走 AndroidBridge 写入 bak/，浏览器走下载

async function exportYearPdf() {
  const btn = document.getElementById('printBtn');
  const el = document.querySelector('.year-view');
  if (!el) {
    alert('请先切换到年视图再导出 PDF');
    return;
  }
  if (typeof html2canvas === 'undefined' || typeof window.jspdf === 'undefined') {
    alert('PDF 组件未加载，请刷新页面重试');
    return;
  }

  btn.disabled = true;
  btn.textContent = '生成中...';
  const oldZoom = el.style.zoom;
  try {
    // 临时取消网页缩放，保证截图按原始尺寸渲染
    el.style.zoom = '1';
    // 临时展开横向滚动容器，保证 12 个月完整渲染
    const oldOverflow = el.style.overflow;
    const oldWidth = el.style.width;
    el.style.overflow = 'visible';
    el.style.width = el.scrollWidth + 'px';

    const canvas = await html2canvas(el, {
      scale: 4,                 // 高清：4 倍位图，放大查看不发虚
      backgroundColor: '#f5f2ea',
      useCORS: true
    });

    el.style.overflow = oldOverflow;
    el.style.width = oldWidth;
    el.style.zoom = oldZoom;

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = pdf.internal.pageSize.getWidth();   // 297mm
    const pageH = pdf.internal.pageSize.getHeight();  // 210mm
    const imgW = pageW - 8;
    const imgH = canvas.height / canvas.width * imgW;
    // 注：jsPDF 对大尺寸 PNG 解析不稳（报"Incomplete or corrupt PNG file"），
    // 故用高质量 JPEG（scale=4 下打印清晰度足够）
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG',
      4, Math.max(0, (pageH - imgH) / 2), imgW, imgH);

    // 文件名：日期_版本号.pdf（与备份导出规则一致）
    const now = new Date();
    const p = x => String(x).padStart(2, '0');
    const datePart = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`;
    const name = `${datePart}_${Store.meta.ver}_年度视图.pdf`;
    const b64 = pdf.output('datauristring').split(',')[1];

    if (window.AndroidBridge && window.AndroidBridge.saveBackupBase64) {
      const result = window.AndroidBridge.saveBackupBase64(b64, name);
      alert('PDF 已保存：' + result);
      return;
    }
    const blob = pdf.output('blob');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    alert('已发起下载：' + name +
      '\n网页没有服务器写盘权限，文件保存在浏览器的下载目录。' +
      '\n按 Ctrl+J 可打开下载列表查看位置。');
  } catch (e) {
    alert('PDF 生成失败：' + e.message);
  } finally {
    el.style.zoom = oldZoom;
    btn.disabled = false;
    btn.textContent = '打印';
  }
}
