// =============================================
// JSON 智能对比工具 v2 — UI Logic
// =============================================

// ===== DOM References =====
const $ = id => document.getElementById(id);
const leftInput = $('leftInput');
const rightInput = $('rightInput');
const leftBadge = $('leftBadge');
const rightBadge = $('rightBadge');
const leftInfo = $('leftInfo');
const rightInfo = $('rightInfo');
const diffBtn = $('diffBtn');
const swapBtn = $('swapBtn');
const clearBtn = $('clearBtn');
const settingsBtn = $('settingsBtn');
const settingsPanel = $('settingsPanel');
const formatLeftBtn = $('formatLeftBtn');
const formatRightBtn = $('formatRightBtn');
const pasteLeftBtn = $('pasteLeftBtn');
const pasteRightBtn = $('pasteRightBtn');
const exportBtn = $('exportBtn');
const copyAllBtn = $('copyAllBtn');
const diffResult = $('resultContent');
const resultStats = $('resultStats');
const resultFooter = $('resultFooter');
const resultPath = $('resultPath');
const resultTiming = $('resultTiming');
const collapseAllBtn = $('collapseAllBtn');
const expandAllBtn = $('expandAllBtn');
const ignoreWhitespace = $('ignoreWhitespace');
const showUnchanged = $('showUnchanged');
const autoCollapse = $('autoCollapse');

// ===== State =====
let diffTree = null;
let viewMode = 'tree'; // tree | side | unified
let theme = 'dark';    // dark | light
let settings = {};

// ===== Theme =====
function applyTheme(themeName) {
  document.documentElement.setAttribute('data-theme', themeName);
  document.querySelectorAll('.theme-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.themeValue === themeName);
  });
}

// ===== Init: Load settings =====
(async function loadSettings() {
  if (typeof chrome !== 'undefined' && chrome.storage) {
    try {
      const result = await chrome.storage.sync.get({
        ignoreWhitespace: true,
        showUnchanged: false,
        autoCollapse: true,
        viewMode: 'tree',
        theme: 'dark'
      });
      settings = result;
      ignoreWhitespace.checked = result.ignoreWhitespace;
      showUnchanged.checked = result.showUnchanged;
      autoCollapse.checked = result.autoCollapse;
      viewMode = result.viewMode;
      theme = result.theme;
      applyTheme(theme);
      document.querySelectorAll('.view-mode-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.mode === viewMode);
      });
    } catch(e) { /* chrome.storage unavailable in some contexts */ }
  }
})();

function saveSettings() {
  settings.ignoreWhitespace = ignoreWhitespace.checked;
  settings.showUnchanged = showUnchanged.checked;
  settings.autoCollapse = autoCollapse.checked;
  settings.viewMode = viewMode;
  settings.theme = theme;
  if (typeof chrome !== 'undefined' && chrome.storage) {
    chrome.storage.sync.set(settings).catch(() => {});
  }
}

// ===== JSON Validation =====
function validateJSON(text) {
  if (!text.trim()) return { valid: false, data: null, error: null };
  try {
    const data = JSON.parse(text);
    return { valid: true, data, error: null };
  } catch (e) {
    return { valid: false, data: null, error: e.message };
  }
}

function updateInputStatus(input, badgeEl, infoEl) {
  const text = input.value;
  const lines = text.split('\n').length;
  const chars = text.length;
  infoEl.textContent = `行: ${lines} | 字符: ${chars}`;

  if (!text.trim()) {
    badgeEl.textContent = '等待输入';
    badgeEl.className = 'badge waiting';
    return;
  }
  const result = validateJSON(text);
  badgeEl.textContent = result.valid ? '✓ 有效' : `✗ ${result.error}`;
  badgeEl.className = `badge ${result.valid ? 'valid' : 'invalid'}`;
}

leftInput.addEventListener('input', () => updateInputStatus(leftInput, leftBadge, leftInfo));
rightInput.addEventListener('input', () => updateInputStatus(rightInput, rightBadge, rightInfo));

// ===== Format =====
function format(textarea) {
  const text = textarea.value.trim();
  if (!text) return;
  try {
    textarea.value = JSON.stringify(JSON.parse(text), null, 2);
    textarea.dispatchEvent(new Event('input'));
    showToast('已格式化', 'success');
  } catch {
    showToast('JSON 格式无效', 'error');
  }
}
formatLeftBtn.addEventListener('click', () => format(leftInput));
formatRightBtn.addEventListener('click', () => format(rightInput));

// ===== Paste =====
async function pasteTo(textarea) {
  try {
    const text = await navigator.clipboard.readText();
    textarea.value = text;
    textarea.dispatchEvent(new Event('input'));
    showToast('已粘贴', 'success');
  } catch {
    showToast('无法读取剪贴板，请手动粘贴', 'error');
  }
}
pasteLeftBtn.addEventListener('click', () => pasteTo(leftInput));
pasteRightBtn.addEventListener('click', () => pasteTo(rightInput));

// ===== Swap =====
swapBtn.addEventListener('click', () => {
  [leftInput.value, rightInput.value] = [rightInput.value, leftInput.value];
  leftInput.dispatchEvent(new Event('input'));
  rightInput.dispatchEvent(new Event('input'));
  showToast('左右已交换', 'info');
});

// ===== Clear =====
clearBtn.addEventListener('click', () => {
  leftInput.value = '';
  rightInput.value = '';
  leftInput.dispatchEvent(new Event('input'));
  rightInput.dispatchEvent(new Event('input'));
  resetResult();
});

// ===== Settings toggle =====
settingsBtn.addEventListener('click', () => {
  settingsPanel.hidden = !settingsPanel.hidden;
});

document.querySelectorAll('.view-mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.view-mode-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    viewMode = btn.dataset.mode;
    saveSettings();
    if (diffTree) renderResult(diffTree);
  });
});

// ===== Theme toggle =====
document.querySelectorAll('.theme-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    theme = btn.dataset.themeValue;
    applyTheme(theme);
    saveSettings();
  });
});

// ===== Option change =====
[ignoreWhitespace, showUnchanged, autoCollapse].forEach(el => {
  el.addEventListener('change', () => {
    saveSettings();
    if (diffTree) renderResult(diffTree);
  });
});

// ===== Collapse / Expand All =====
collapseAllBtn.addEventListener('click', () => {
  if (!diffTree) return;
  setCollapseAll(diffTree, true);
  renderResult(diffTree);
});
expandAllBtn.addEventListener('click', () => {
  if (!diffTree) return;
  setCollapseAll(diffTree, false);
  renderResult(diffTree);
});

function setCollapseAll(node, collapse) {
  if (!node || !node.children) return;
  node.collapsed = collapse || (node.type === 'unchanged' && node.depth > 2);
  for (const child of node.children) {
    setCollapseAll(child, collapse);
  }
}

// ===== Main Diff Action =====
diffBtn.addEventListener('click', runDiff);

async function runDiff() {
  const leftText = leftInput.value.trim();
  const rightText = rightInput.value.trim();

  if (!leftText || !rightText) {
    showToast('请先在左右两侧输入 JSON', 'error');
    return;
  }

  const lr = validateJSON(leftText);
  const rr = validateJSON(rightText);
  if (!lr.valid) { showToast('左侧 JSON 无效: ' + lr.error, 'error'); return; }
  if (!rr.valid) { showToast('右侧 JSON 无效: ' + rr.error, 'error'); return; }

  diffBtn.disabled = true;
  diffBtn.innerHTML = '<span class="spinner"></span> 对比中...';

  // Yield to let UI update
  await sleep(50);

  try {
    const start = performance.now();
    diffTree = diff(lr.data, rr.data, { ignoreWhitespace: ignoreWhitespace.checked });
    const elapsed = Math.round(performance.now() - start);

    renderResult(diffTree);
    updateStats(diffTree);
    exportBtn.disabled = false;
    copyAllBtn.disabled = false;
    collapseAllBtn.disabled = false;
    expandAllBtn.disabled = false;
    resultFooter.hidden = false;
    resultTiming.textContent = `${elapsed}ms`;

    const stats = countChanges(diffTree);
    const msg = [stats.added && `+${stats.added} 新增`, stats.removed && `-${stats.removed} 删除`,
                 stats.changed && `~${stats.changed} 修改`].filter(Boolean).join('，') || '完全一致';
    showToast(msg, stats.added + stats.removed + stats.changed > 0 ? 'success' : 'info');
  } catch (e) {
    showToast('对比出错: ' + e.message, 'error');
    console.error(e);
  } finally {
    diffBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg> 开始对比';
    diffBtn.disabled = false;
  }
}

// ===== Render =====
function renderResult(tree) {
  if (!tree) return resetResult();

  const showAll = showUnchanged.checked;

  switch (viewMode) {
    case 'side': renderSideBySide(tree); break;
    case 'unified': renderUnified(tree, showAll); break;
    default: renderTree(tree, showAll); break;
  }
}

// ===== Tree View =====
function renderTree(node, showAll, depth = 0) {
  let html = '<div class="diff-tree">';
  html += renderTreeNode(node, showAll, 0);
  html += '</div>';
  diffResult.innerHTML = html;

  // Attach toggle and copy events
  diffResult.querySelectorAll('.diff-toggle').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const path = el.dataset.path;
      const node = findNodeByPath(diffTree, path);
      if (node) {
        node.collapsed = !node.collapsed;
        renderResult(diffTree);
      }
    });
  });

  diffResult.querySelectorAll('.diff-copy-btn').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const text = el.dataset.copy;
      copyToClipboard(text);
      showToast('已复制', 'success');
    });
  });
}

function renderTreeNode(node, showAll, depth) {
  if (!node) return '';
  if (!showAll && node.type === 'unchanged' && !node.children?.length) return '';
  if (!showAll && node.type === 'unchanged' && depth > 1) return '';

  const indent = node.depth * 16;
  const hasChildren = node.children && node.children.length > 0;
  const isCollapsed = node.collapsed && hasChildren;
  const toggleIcon = hasChildren ? (isCollapsed ? '▸' : '▾') : '';
  const gutter = getGutter(node.type);
  const rowClass = `node-${node.type}`;
  const collapsedClass = isCollapsed ? 'collapsed' : '';

  const keyHtml = node.key ? `<span class="diff-key-label">${escapeHtml(node.key)}</span>` : '';
  const valueHtml = renderNodeValue(node);
  let typeBadge = '';
  if (hasChildren && node.type !== 'unchanged') {
    const stats = countChanges(node);
    const parts = [];
    if (stats.added) parts.push(`+${stats.added}`);
    if (stats.removed) parts.push(`-${stats.removed}`);
    if (stats.changed) parts.push(`~${stats.changed}`);
    if (parts.length) typeBadge = `<span class="diff-type-badge">${parts.join(' ')}</span>`;
  }

  let childrenHtml = '';
  if (hasChildren && !isCollapsed) {
    const filteredChildren = showAll ? node.children : node.children.filter(c =>
      c.type !== 'unchanged' || (c.children && c.children.some(gc => gc.type !== 'unchanged'))
    );
    childrenHtml = '<div class="diff-children">';
    for (const child of filteredChildren) {
      childrenHtml += renderTreeNode(child, showAll, depth + 1);
    }
    childrenHtml += '</div>';
  }

  const pathAttr = escapeHtml(node.path);
  const copyText = node.type === 'changed'
    ? `${node.path}: ${node.oldValue} → ${node.newValue}`
    : node.type === 'added'
    ? `${node.path}: ${node.newValue}`
    : node.type === 'removed'
    ? `${node.path}: ${node.oldValue}`
    : '';

  return `<div class="diff-tree-node ${collapsedClass}">
    <div class="diff-tree-row ${rowClass}" style="padding-left:${indent}px" data-path="${pathAttr}">
      <span class="diff-toggle" data-path="${pathAttr}">${toggleIcon}</span>
      <span class="diff-gutter">${gutter}</span>
      ${keyHtml}
      <span class="diff-value">${valueHtml}</span>
      ${typeBadge}
      ${copyText ? `<button class="diff-copy-btn" data-copy="${escapeHtml(copyText)}" title="复制">📋</button>` : ''}
    </div>
    ${childrenHtml}
  </div>`;
}

function renderNodeValue(node) {
  switch (node.type) {
    case 'added':
      return `<span style="color:var(--green)">${syntaxHighlight(node.newValue)}</span>`;
    case 'removed':
      return `<span style="color:var(--red);text-decoration:line-through">${syntaxHighlight(node.oldValue)}</span>`;
    case 'changed':
      if (node.wordDiff) {
        return renderWordDiff(node.wordDiff);
      }
      return `<span class="old">${syntaxHighlight(node.oldValue)}</span> → <span class="new">${syntaxHighlight(node.newValue)}</span>`;
    case 'unchanged':
      return `<span style="color:var(--text-muted)">${syntaxHighlight(node.value)}</span>`;
    case 'modified':
      return node.children?.length
        ? `<span style="color:var(--text-dim)">${node.childCount} 个字段</span>`
        : '';
    default:
      return '';
  }
}

function renderWordDiff(segments) {
  if (!segments) return '';
  return segments.map(s => {
    switch (s.type) {
      case 'same': return `<span class="diff-word diff-word-same">${escapeHtml(s.text)}</span>`;
      case 'removed': return `<span class="diff-word diff-word-removed">${escapeHtml(s.text)}</span>`;
      case 'added': return `<span class="diff-word diff-word-added">${escapeHtml(s.text)}</span>`;
      default: return escapeHtml(s.text);
    }
  }).join('');
}

function getGutter(type) {
  switch (type) {
    case 'added': return '+';
    case 'removed': return '−';
    case 'changed': return '~';
    case 'modified': return ' ';
    default: return ' ';
  }
}

// ===== Side-by-Side View =====
function renderSideBySide(tree) {
  const flat = flattenDiff(tree);
  const showAll = showUnchanged.checked;
  const filtered = showAll ? flat : flat.filter(d => d.type !== 'unchanged');

  // Build left and right content
  let leftHtml = '<div class="diff-side-header">左侧 (基准)</div>';
  let rightHtml = '<div class="diff-side-header">右侧 (新版本)</div>';

  for (const d of filtered) {
    const rowClass = d.type;
    if (d.type === 'added') {
      leftHtml += `<div class="diff-side-line ${rowClass}" style="padding-left:${16 + d.depth * 16}px"><span class="diff-gutter">+</span><span style="color:var(--text-dim)">—</span></div>`;
      rightHtml += `<div class="diff-side-line ${rowClass}" style="padding-left:${16 + d.depth * 16}px"><span class="diff-gutter">+</span><span style="color:var(--green)">${syntaxHighlight(d.newValue)}</span></div>`;
    } else if (d.type === 'removed') {
      leftHtml += `<div class="diff-side-line ${rowClass}" style="padding-left:${16 + d.depth * 16}px"><span class="diff-gutter">−</span><span style="color:var(--red)">${syntaxHighlight(d.oldValue)}</span></div>`;
      rightHtml += `<div class="diff-side-line ${rowClass}" style="padding-left:${16 + d.depth * 16}px"><span class="diff-gutter">−</span><span style="color:var(--text-dim)">—</span></div>`;
    } else if (d.type === 'changed') {
      leftHtml += `<div class="diff-side-line ${rowClass}" style="padding-left:${16 + d.depth * 16}px"><span class="diff-gutter">~</span><span style="color:var(--red)">${syntaxHighlight(d.oldValue)}</span></div>`;
      rightHtml += `<div class="diff-side-line ${rowClass}" style="padding-left:${16 + d.depth * 16}px"><span class="diff-gutter">~</span><span style="color:var(--green)">${syntaxHighlight(d.newValue)}</span></div>`;
    } else if (d.type === 'unchanged') {
      leftHtml += `<div class="diff-side-line" style="padding-left:${16 + d.depth * 16}px"><span class="diff-gutter"> </span><span style="color:var(--text-muted)">${syntaxHighlight(d.value)}</span></div>`;
      rightHtml += `<div class="diff-side-line" style="padding-left:${16 + d.depth * 16}px"><span class="diff-gutter"> </span><span style="color:var(--text-muted)">${syntaxHighlight(d.value)}</span></div>`;
    }
  }

  diffResult.innerHTML = `<div class="diff-side"><div class="diff-side-panel">${leftHtml}</div><div class="diff-side-panel">${rightHtml}</div></div>`;
}

// ===== Unified View =====
function renderUnified(tree, showAll) {
  const flat = flattenDiff(tree);
  const filtered = showAll ? flat : flat.filter(d => d.type !== 'unchanged');

  if (!filtered.length) {
    diffResult.innerHTML = `<div class="empty-state"><div class="empty-icon">✓</div><p class="empty-title">完全一致</p><p class="empty-sub">两个 JSON 没有任何差异</p></div>`;
    return;
  }

  let html = '<div class="diff-tree">';
  for (const d of filtered) {
    const gutter = getGutter(d.type);
    const rowClass = d.type;
    let content;
    if (d.type === 'added') {
      content = `<span style="color:var(--green)">${syntaxHighlight(d.newValue)}</span>`;
    } else if (d.type === 'removed') {
      content = `<span style="color:var(--red);text-decoration:line-through">${syntaxHighlight(d.oldValue)}</span>`;
    } else if (d.type === 'changed') {
      content = `<span style="color:var(--red);text-decoration:line-through">${syntaxHighlight(d.oldValue)}</span> → <span style="color:var(--green)">${syntaxHighlight(d.newValue)}</span>`;
    } else {
      content = `<span style="color:var(--text-muted)">${syntaxHighlight(d.value)}</span>`;
    }

    const keyLabel = `<span class="diff-key-label">${escapeHtml(d.path)}</span>`;
    html += `<div class="diff-tree-row ${rowClass}" style="padding-left:${16 + d.depth * 16}px">
      <span class="diff-gutter">${gutter}</span>
      ${keyLabel}
      <span class="diff-value">${content}</span>
    </div>`;
  }
  html += '</div>';
  diffResult.innerHTML = html;
}

// ===== Stats =====
function updateStats(tree) {
  const stats = countChanges(tree);
  resultStats.innerHTML = `
    <span class="stat added">+${stats.added}</span>
    <span class="stat removed">−${stats.removed}</span>
    <span class="stat changed">~${stats.changed}</span>
    <span class="stat unchanged">=${stats.modified + stats.unchanged}</span>`;
}

function resetResult() {
  diffTree = null;
  diffResult.innerHTML = `<div class="empty-state">
    <div class="empty-icon">⧩</div>
    <p class="empty-title">JSON 差异对比工具</p>
    <p class="empty-sub">在左右两侧输入 JSON，点击「开始对比」或按 <kbd>Ctrl</kbd>+<kbd>Enter</kbd></p>
  </div>`;
  resultStats.innerHTML = '<span class="stat added">+0</span><span class="stat removed">−0</span><span class="stat changed">~0</span><span class="stat unchanged">=0</span>';
  exportBtn.disabled = true;
  copyAllBtn.disabled = true;
  collapseAllBtn.disabled = true;
  expandAllBtn.disabled = true;
  resultFooter.hidden = true;
}

// ===== Export HTML Report =====
exportBtn.addEventListener('click', () => {
  if (!diffTree) return;
  const stats = countChanges(diffTree);
  const html = generateHtmlReport(diffTree, stats, leftInput.value, rightInput.value);
  const filename = `json-diff-report-${formatTimestamp()}.html`;
  downloadText(html, filename);
  showToast('HTML 报告已导出', 'success');
});

function formatTimestamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function generateHtmlReport(tree, stats, leftRaw, rightRaw) {
  const now = new Date().toLocaleString();
  const hasDiffs = stats.added + stats.removed + stats.changed > 0;

  // Truncate raw inputs for summary display
  const leftSummary = leftRaw.length > 800 ? leftRaw.substring(0, 800) + '\n\n/* ... 已截断，完整内容共 ' + leftRaw.length + ' 字符 ... */' : leftRaw;
  const rightSummary = rightRaw.length > 800 ? rightRaw.substring(0, 800) + '\n\n/* ... 已截断，完整内容共 ' + rightRaw.length + ' 字符 ... */' : rightRaw;

  const treeHtml = renderReportTree(tree, false, 0);
  const reportFilename = 'json-diff-report.html';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>JSON Diff 对比报告</title>
<style>
  :root {
    --bg: #0d1117;
    --surface: #161b22;
    --raised: #1c2333;
    --hover: #21262d;
    --border: #30363d;
    --text: #e6edf3;
    --text-muted: #8b949e;
    --text-dim: #6e7681;
    --accent: #58a6ff;
    --green: #3fb950;
    --green-bg: rgba(63,185,80,0.12);
    --red: #f85149;
    --red-bg: rgba(248,81,73,0.12);
    --yellow: #d29922;
    --yellow-bg: rgba(210,153,34,0.12);
    --gray-bg: rgba(72,79,88,0.12);
    --font-mono: 'JetBrains Mono','Consolas','SF Mono','Fira Code',monospace;
    --font-sans: -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Oxygen,Ubuntu,sans-serif;
  }
  * { margin:0; padding:0; box-sizing:border-box; }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-sans);
    font-size: 13px;
    line-height: 1.6;
    padding: 0;
  }
  .container { max-width: 1100px; margin: 0 auto; padding: 24px 20px; }

  /* ===== Header ===== */
  .report-header {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 20px 24px;
    margin-bottom: 20px;
  }
  .report-header h1 {
    font-size: 18px;
    font-weight: 700;
    margin-bottom: 4px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .report-header .logo-icon {
    font-family: var(--font-mono);
    font-size: 20px;
    color: var(--accent);
  }
  .report-meta {
    font-size: 12px;
    color: var(--text-dim);
    margin-top: 6px;
  }
  .report-meta span { margin-right: 16px; }

  /* ===== Stats ===== */
  .stats-bar {
    display: flex;
    gap: 10px;
    margin-top: 14px;
    flex-wrap: wrap;
  }
  .stat-pill {
    font-size: 12px;
    font-weight: 600;
    padding: 3px 12px;
    border-radius: 12px;
  }
  .stat-pill.added { color: var(--green); background: var(--green-bg); }
  .stat-pill.removed { color: var(--red); background: var(--red-bg); }
  .stat-pill.changed { color: var(--yellow); background: var(--yellow-bg); }
  .stat-pill.unchanged { color: var(--text-dim); background: var(--gray-bg); }
  .stat-pill.total { color: var(--accent); background: rgba(88,166,255,0.1); }

  /* ===== Section ===== */
  .section {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    margin-bottom: 16px;
    overflow: hidden;
  }
  .section-title {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    font-size: 13px;
    font-weight: 600;
    background: var(--raised);
    border-bottom: 1px solid var(--border);
    cursor: default;
  }
  .section-title .badge {
    font-size: 10px;
    font-weight: 500;
    padding: 1px 7px;
    border-radius: 8px;
    color: var(--text-muted);
    background: var(--gray-bg);
  }
  .section-body {
    padding: 12px 16px;
  }

  /* ===== Input Summary ===== */
  .input-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
    background: var(--border);
  }
  .input-pane {
    background: var(--bg);
    padding: 12px;
  }
  .input-pane h3 {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    color: var(--text-dim);
    margin-bottom: 6px;
  }
  .input-pane pre {
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.5;
    color: var(--text-muted);
    white-space: pre-wrap;
    word-break: break-all;
    max-height: 200px;
    overflow: auto;
  }

  /* ===== Diff Tree ===== */
  .diff-tree {
    font-family: var(--font-mono);
    font-size: 12.5px;
    line-height: 1.7;
    user-select: text;
  }
  .diff-tree details {
    margin-left: 0;
  }
  .diff-tree details details {
    margin-left: 4px;
  }
  .diff-tree summary {
    display: flex;
    align-items: center;
    gap: 2px;
    cursor: pointer;
    user-select: none;
    padding: 2px 4px;
    border-radius: 3px;
    list-style: none;
    min-height: 26px;
  }
  .diff-tree summary::-webkit-details-marker { display: none; }
  .diff-tree summary:hover { background: var(--hover); }
  .diff-tree details[open] > summary .toggle-icon { transform: rotate(90deg); }

  .diff-tree .gutter {
    display: inline-block;
    width: 22px;
    flex-shrink: 0;
    text-align: center;
    font-weight: 700;
    font-size: 11px;
  }
  .diff-tree .key {
    color: var(--accent);
    flex-shrink: 0;
  }
  .diff-tree .key::after { content: ':'; color: var(--text-dim); margin-right: 2px; }
  .diff-tree .value {
    white-space: pre-wrap;
    word-break: break-all;
  }
  .diff-tree .toggle-icon {
    display: inline-block;
    width: 16px;
    flex-shrink: 0;
    color: var(--text-dim);
    font-size: 10px;
    text-align: center;
  }
  .diff-tree .leaf-row {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 2px 4px 2px 20px;
    border-radius: 3px;
    min-height: 26px;
  }
  .diff-tree .leaf-row:hover { background: var(--hover); }

  /* Type colors */
  .row-added, .summary-added, .leaf-added { background: var(--green-bg); }
  .row-removed, .summary-removed, .leaf-removed { background: var(--red-bg); }
  .row-changed, .summary-changed, .leaf-changed { background: var(--yellow-bg); }
  .row-modified { background: rgba(88,166,255,0.06); }

  .gutter.added { color: var(--green); }
  .gutter.removed { color: var(--red); }
  .gutter.changed { color: var(--yellow); }

  .val-added { color: var(--green); }
  .val-removed { color: var(--red); text-decoration: line-through; }
  .val-changed-old { color: var(--red); text-decoration: line-through; }
  .val-changed-new { color: var(--green); }
  .val-unchanged { color: var(--text-muted); }

  /* Word diff */
  .word-same { color: inherit; }
  .word-removed { background: rgba(248,81,73,0.35); color: var(--red); text-decoration: line-through; border-radius: 2px; padding: 0 1px; }
  .word-added { background: rgba(63,185,80,0.35); color: var(--green); border-radius: 2px; padding: 0 1px; }

  /* Syntax highlight */
  .s-string { color: #a5d6ff; }
  .s-number { color: #79c0ff; }
  .s-boolean { color: #ffa657; }
  .s-null { color: #ff7b72; }
  .s-punct { color: var(--text-dim); }

  /* Type badge */
  .type-badge {
    font-size: 9px;
    padding: 0 5px;
    border-radius: 3px;
    background: var(--hover);
    color: var(--text-dim);
    margin-left: 6px;
    white-space: nowrap;
  }

  /* Arrow */
  .arrow { color: var(--text-dim); margin: 0 4px; }

  /* Empty state */
  .empty-diff {
    text-align: center;
    padding: 40px 20px;
    color: var(--text-dim);
  }
  .empty-diff .icon { font-size: 40px; opacity: 0.3; }
  .empty-diff p { margin-top: 8px; font-size: 14px; }

  @media print {
    body { background: #fff; color: #000; }
    .report-header, .section { border-color: #ccc; }
    .diff-tree summary:hover { background: none; }
  }
</style>
</head>
<body>
<div class="container">

  <!-- ===== Header ===== -->
  <div class="report-header">
    <h1><span class="logo-icon">{⧩}</span> JSON Diff 对比报告</h1>
    <div class="report-meta">
      <span>📅 ${escapeHtml(now)}</span>
      <span>📄 ${escapeHtml(reportFilename)}</span>
    </div>
    <div class="stats-bar">
      <span class="stat-pill added">+${stats.added} 新增</span>
      <span class="stat-pill removed">−${stats.removed} 删除</span>
      <span class="stat-pill changed">~${stats.changed} 修改</span>
      <span class="stat-pill unchanged">=${stats.modified + stats.unchanged} 未变更</span>
      <span class="stat-pill total">📊 共 ${stats.added + stats.removed + stats.changed + stats.modified + stats.unchanged} 项</span>
    </div>
  </div>

  <!-- ===== Input Data ===== -->
  <div class="section">
    <div class="section-title">
      📝 输入数据
      <span class="badge">左侧 ${leftRaw.length} 字符</span>
      <span class="badge">右侧 ${rightRaw.length} 字符</span>
    </div>
    <div class="section-body" style="padding:0">
      <div class="input-grid">
        <div class="input-pane">
          <h3>左侧 (基准)</h3>
          <pre>${escapeHtml(leftSummary)}</pre>
        </div>
        <div class="input-pane">
          <h3>右侧 (新版本)</h3>
          <pre>${escapeHtml(rightSummary)}</pre>
        </div>
      </div>
    </div>
  </div>

  <!-- ===== Diff Tree ===== -->
  <div class="section">
    <div class="section-title">
      ${hasDiffs ? '🔍 差异详情' : '✓ 完全一致'}
      <span class="badge">${hasDiffs ? stats.added + stats.removed + stats.changed + ' 项差异' : '无差异'}</span>
    </div>
    <div class="section-body">
      <div class="diff-tree">
        ${hasDiffs ? treeHtml : '<div class="empty-diff"><div class="icon">✓</div><p>两个 JSON 完全一致，没有任何差异</p></div>'}
      </div>
    </div>
  </div>

  <!-- ===== Footer ===== -->
  <div style="text-align:center;padding:16px 0;color:var(--text-dim);font-size:11px">
    由 JSON Diff Tool v2 生成 · Nous Research
  </div>

</div>
</body>
</html>`;
}

function renderReportTree(node, showAll, depth) {
  if (!node) return '';
  if (!showAll && node.type === 'unchanged' && !node.children?.length) return '';
  if (!showAll && node.type === 'unchanged' && depth > 1) return '';

  const hasChildren = node.children && node.children.length > 0;
  const indent = 20 + node.depth * 16;
  const gutterIcon = getGutter(node.type);
  const keyHtml = node.key ? `<span class="key">${escapeHtml(node.key)}</span>` : '';

  // Value display
  let valueHtml = '';
  if (node.type === 'added') {
    valueHtml = `<span class="value val-added">${reportSyntaxHighlight(node.newValue)}</span>`;
  } else if (node.type === 'removed') {
    valueHtml = `<span class="value val-removed">${reportSyntaxHighlight(node.oldValue)}</span>`;
  } else if (node.type === 'changed') {
    if (node.wordDiff) {
      valueHtml = `<span class="value">${renderReportWordDiff(node.wordDiff)}</span>`;
    } else {
      valueHtml = `<span class="value"><span class="val-changed-old">${reportSyntaxHighlight(node.oldValue)}</span><span class="arrow">→</span><span class="val-changed-new">${reportSyntaxHighlight(node.newValue)}</span></span>`;
    }
  } else if (node.type === 'unchanged') {
    valueHtml = `<span class="value val-unchanged">${reportSyntaxHighlight(node.value)}</span>`;
  } else if (node.type === 'modified') {
    valueHtml = hasChildren ? `<span class="value" style="color:var(--text-dim)">${node.childCount} 个字段</span>` : '';
  }

  // Type badge for containers
  let typeBadge = '';
  if (hasChildren && node.type !== 'unchanged') {
    const s = countChanges(node);
    const parts = [];
    if (s.added) parts.push(`+${s.added}`);
    if (s.removed) parts.push(`-${s.removed}`);
    if (s.changed) parts.push(`~${s.changed}`);
    if (parts.length) typeBadge = `<span class="type-badge">${parts.join(' ')}</span>`;
  }

  const rowClass = node.type === 'unchanged' ? '' : ` row-${node.type}`;

  if (hasChildren) {
    // Filter children for display
    const filteredChildren = showAll ? node.children : node.children.filter(c =>
      c.type !== 'unchanged' || (c.children && c.children.some(gc => gc.type !== 'unchanged'))
    );
    if (!filteredChildren.length && !showAll) return '';

    const childrenHtml = filteredChildren.map(c => renderReportTree(c, showAll, depth + 1)).join('');

    // Check if all children are leaves (no further nesting) to avoid nested details
    const allLeaves = filteredChildren.every(c => !(c.children && c.children.length > 0));

    if (allLeaves) {
      // Simple collapsible container
      return `<details${depth > 2 ? ' open' : ''}>
        <summary class="${rowClass}">
          <span class="toggle-icon">▶</span>
          <span class="gutter ${node.type}">${gutterIcon}</span>
          ${keyHtml}
          <span class="value" style="color:var(--text-dim)">${node.childCount} 个字段</span>
          ${typeBadge}
        </summary>
        ${childrenHtml}
      </details>`;
    }

    return `<details${depth > 2 ? ' open' : ''}>
      <summary class="${rowClass}">
        <span class="toggle-icon">▶</span>
        <span class="gutter ${node.type}">${gutterIcon}</span>
        ${keyHtml}
        <span class="value" style="color:var(--text-dim)">${node.childCount} 个字段</span>
        ${typeBadge}
      </summary>
      ${childrenHtml}
    </details>`;
  }

  // Leaf node
  return `<div class="leaf-row${rowClass}" style="padding-left:${indent}px">
    <span class="gutter ${node.type}">${gutterIcon}</span>
    ${keyHtml}
    ${valueHtml}
    ${typeBadge}
  </div>`;
}

function renderReportWordDiff(segments) {
  if (!segments) return '';
  return segments.map(s => {
    switch (s.type) {
      case 'same': return `<span class="word-same">${escapeHtml(s.text)}</span>`;
      case 'removed': return `<span class="word-removed">${escapeHtml(s.text)}</span>`;
      case 'added': return `<span class="word-added">${escapeHtml(s.text)}</span>`;
      default: return escapeHtml(s.text);
    }
  }).join('');
}

function reportSyntaxHighlight(json) {
  if (typeof json !== 'string') return escapeHtml(String(json));
  let html = escapeHtml(json);
  html = html.replace(/"((?:[^"\\]|\\.)*)"/g, '<span class="s-string">$&</span>');
  html = html.replace(/\b(-?\d+\.?\d*)\b/g, '<span class="s-number">$1</span>');
  html = html.replace(/\b(true|false)\b/g, '<span class="s-boolean">$1</span>');
  html = html.replace(/\bnull\b/g, '<span class="s-null">null</span>');
  html = html.replace(/([{}[\]])/g, '<span class="s-punct">$1</span>');
  return html;
}

// ===== Copy All =====
copyAllBtn.addEventListener('click', () => {
  if (!diffTree) return;
  const flat = flattenDiff(diffTree).filter(d => d.type !== 'unchanged');

  const lines = flat.map(d => {
    switch (d.type) {
      case 'added': return `[+] ${d.path}: ${d.newValue}`;
      case 'removed': return `[-] ${d.path}: ${d.oldValue}`;
      case 'changed': return `[~] ${d.path}: ${d.oldValue} → ${d.newValue}`;
      default: return '';
    }
  }).filter(Boolean);

  copyToClipboard(lines.join('\n'));
  showToast(`已复制 ${lines.length} 条差异`, 'success');
});

// ===== Helpers =====
function findNodeByPath(root, targetPath) {
  if (!root) return null;
  if (root.path === targetPath) return root;
  if (root.children) {
    for (const child of root.children) {
      const found = findNodeByPath(child, targetPath);
      if (found) return found;
    }
  }
  return null;
}

function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

function downloadText(text, filename) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function showToast(msg, type = 'success') {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; toast.style.transition = 'opacity 0.3s'; setTimeout(() => toast.remove(), 300); }, 2500);
}

// ===== Keyboard Shortcuts =====
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    diffBtn.click();
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'F') {
    e.preventDefault();
    format(leftInput);
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'E') {
    e.preventDefault();
    swapBtn.click();
  }
});

// ===== Init with sample data =====
(function init() {
  const sampleLeft = {
    name: "张三",
    age: 30,
    email: "zhangsan@example.com",
    address: {
      city: "北京",
      zip: "100000",
      details: { street: "朝阳路", building: "A座" }
    },
    hobbies: ["读书", "游泳", "跑步", "下棋"],
    scores: [85, 90, 78],
    settings: { theme: "dark", lang: "zh-CN", notifications: true }
  };
  const sampleRight = {
    name: "张三",
    age: 31,
    phone: "13800138000",
    address: {
      city: "上海",
      zip: "200000",
      details: { street: "南京路", building: "B座", floor: 18 }
    },
    hobbies: ["读书", "跑步", "游泳", "编程"],
    scores: [85, 90, 95, 88],
    settings: { theme: "light", lang: "zh-CN", notifications: false, autoSave: true }
  };
  leftInput.value = JSON.stringify(sampleLeft, null, 2);
  rightInput.value = JSON.stringify(sampleRight, null, 2);
  leftInput.dispatchEvent(new Event('input'));
  rightInput.dispatchEvent(new Event('input'));
})();
