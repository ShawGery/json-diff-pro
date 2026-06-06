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
let settings = {};

// ===== Init: Load settings =====
(async function loadSettings() {
  if (typeof chrome !== 'undefined' && chrome.storage) {
    try {
      const result = await chrome.storage.sync.get({
        ignoreWhitespace: true,
        showUnchanged: false,
        autoCollapse: true,
        viewMode: 'tree'
      });
      settings = result;
      ignoreWhitespace.checked = result.ignoreWhitespace;
      showUnchanged.checked = result.showUnchanged;
      autoCollapse.checked = result.autoCollapse;
      viewMode = result.viewMode;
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

// ===== Export =====
exportBtn.addEventListener('click', () => {
  if (!diffTree) return;
  const stats = countChanges(diffTree);
  const flat = flattenDiff(diffTree).filter(d => d.type !== 'unchanged');

  let text = '=== JSON Diff Report ===\n';
  text += `Generated: ${new Date().toLocaleString()}\n\n`;
  text += `Summary:\n`;
  text += `  + Added: ${stats.added}\n`;
  text += `  − Removed: ${stats.removed}\n`;
  text += `  ~ Changed: ${stats.changed}\n\n`;
  text += `=== Details ===\n\n`;

  for (const d of flat) {
    switch (d.type) {
      case 'added': text += `[+] ${d.path}: ${d.newValue}\n`; break;
      case 'removed': text += `[-] ${d.path}: ${d.oldValue}\n`; break;
      case 'changed': text += `[~] ${d.path}: ${d.oldValue} → ${d.newValue}\n`; break;
    }
  }

  downloadText(text, `json-diff-${Date.now()}.txt`);
  showToast('报告已导出', 'success');
});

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
