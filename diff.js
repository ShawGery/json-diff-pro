// =============================================
// JSON 智能对比工具 v2 — Core Diff Engine
// =============================================

/**
 * 主入口：对比两个 JSON 值，返回结构化的差异树
 */
function diff(left, right, options = {}) {
  const opts = { ignoreWhitespace: true, ...options };
  const root = buildDiffNode('', '', left, right, 0, opts);
  return root;
}

function buildDiffNode(key, path, left, right, depth, opts) {
  // 类型不同
  if (typeof left !== typeof right || left === null || right === null) {
    if (left === right) {
      return {
        key, path, type: 'unchanged', depth,
        value: formatValue(left),
        children: [], collapsed: false,
        hasChanges: false
      };
    }
    return {
      key, path, type: 'changed', depth,
      oldValue: formatValue(left),
      newValue: formatValue(right),
      children: [], collapsed: false,
      hasChanges: true
    };
  }

  // 基本类型
  if (typeof left !== 'object' || left === null) {
    if (left === right) {
      return {
        key, path, type: 'unchanged', depth,
        value: formatValue(left),
        children: [], collapsed: false,
        hasChanges: false
      };
    }
    // 字符串值做字符级差异
    if (typeof left === 'string' && typeof right === 'string' && left !== right) {
      const wordDiff = diffStrings(left, right);
      return {
        key, path, type: 'changed', depth,
        oldValue: formatValue(left),
        newValue: formatValue(right),
        wordDiff,
        children: [], collapsed: false,
        hasChanges: true
      };
    }
    return {
      key, path, type: 'changed', depth,
      oldValue: formatValue(left),
      newValue: formatValue(right),
      children: [], collapsed: false,
      hasChanges: true
    };
  }

  // 数组对比（使用 LCS）
  if (Array.isArray(left) && Array.isArray(right)) {
    return diffArrays(key, path, left, right, depth, opts);
  }

  // 对象对比
  if (typeof left === 'object' && typeof right === 'object') {
    return diffObjects(key, path, left, right, depth, opts);
  }

  // 类型不匹配
  return {
    key, path, type: 'changed', depth,
    oldValue: formatValue(left),
    newValue: formatValue(right),
    children: [], collapsed: false,
    hasChanges: true
  };
}

/**
 * 对比两个对象
 */
function diffObjects(key, path, left, right, depth, opts) {
  const children = [];
  const allKeys = new Set([...Object.keys(left), ...Object.keys(right)]);
  let hasChanges = false;

  for (const k of sortedKeys(allKeys)) {
    const childPath = path ? `${path}.${k}` : k;
    
    if (!(k in left)) {
      children.push({
        key: k, path: childPath, type: 'added', depth: depth + 1,
        newValue: formatValue(right[k]),
        children: [], collapsed: false,
        hasChanges: true
      });
      hasChanges = true;
    } else if (!(k in right)) {
      children.push({
        key: k, path: childPath, type: 'removed', depth: depth + 1,
        oldValue: formatValue(left[k]),
        children: [], collapsed: false,
        hasChanges: true
      });
      hasChanges = true;
    } else if (isComplexType(left[k]) || isComplexType(right[k])) {
      const childNode = buildDiffNode(k, childPath, left[k], right[k], depth + 1, opts);
      children.push(childNode);
      if (childNode.hasChanges) hasChanges = true;
    } else {
      const childNode = buildDiffNode(k, childPath, left[k], right[k], depth + 1, opts);
      children.push(childNode);
      if (childNode.hasChanges) hasChanges = true;
    }
  }

  const type = hasChanges ? 'modified' : 'unchanged';
  return {
    key, path, type, depth,
    childCount: allKeys.size,
    children,
    collapsed: depth > 2 && !hasChanges,
    hasChanges
  };
}

/**
 * LCS 数组对比 — 比按索引对比精确得多
 */
function diffArrays(key, path, leftArr, rightArr, depth, opts) {
  const children = [];
  let hasChanges = false;

  // Build LCS matching
  const lcsMatrix = buildLCSMatrix(leftArr, rightArr);
  const matches = backtrackLCS(lcsMatrix, leftArr, rightArr);

  // matches 是 { leftIdx, rightIdx, type } 数组
  const usedLeft = new Set();
  const usedRight = new Set();

  for (const m of matches) {
    if (m.type === 'match') {
      const lVal = leftArr[m.leftIdx];
      const rVal = rightArr[m.rightIdx];
      const childPath = `${path}[${m.leftIdx}:${m.rightIdx}]`;
      
      if (lVal === rVal || (typeof lVal === 'object' && typeof rVal === 'object' && lVal !== null && rVal !== null && JSON.stringify(lVal) === JSON.stringify(rVal))) {
        children.push({
          key: `[${m.leftIdx}]`, path: childPath, type: 'unchanged', depth: depth + 1,
          value: formatValue(lVal),
          children: [], collapsed: false,
          hasChanges: false
        });
      } else if (typeof lVal === 'object' && typeof rVal === 'object' && lVal !== null && rVal !== null) {
        const childNode = buildDiffNode(`[${m.leftIdx}]`, childPath, lVal, rVal, depth + 1, opts);
        children.push(childNode);
        if (childNode.hasChanges) hasChanges = true;
      } else {
        children.push({
          key: `[${m.leftIdx}]`, path: childPath, type: 'changed', depth: depth + 1,
          oldValue: formatValue(lVal),
          newValue: formatValue(rVal),
          children: [], collapsed: false,
          hasChanges: true
        });
        hasChanges = true;
      }
      usedLeft.add(m.leftIdx);
      usedRight.add(m.rightIdx);
    } else if (m.type === 'delete') {
      const childPath = `${path}[${m.leftIdx}]`;
      children.push({
        key: `[${m.leftIdx}]`, path: childPath, type: 'removed', depth: depth + 1,
        oldValue: formatValue(leftArr[m.leftIdx]),
        children: [], collapsed: false,
        hasChanges: true
      });
      usedLeft.add(m.leftIdx);
      hasChanges = true;
    } else if (m.type === 'insert') {
      const childPath = `${path}[${m.rightIdx}]`;
      children.push({
        key: `[${m.rightIdx}]`, path: childPath, type: 'added', depth: depth + 1,
        newValue: formatValue(rightArr[m.rightIdx]),
        children: [], collapsed: false,
        hasChanges: true
      });
      usedRight.add(m.rightIdx);
      hasChanges = true;
    }
  }

  // 剩余未匹配的：删除
  for (let i = 0; i < leftArr.length; i++) {
    if (!usedLeft.has(i)) {
      const childPath = `${path}[${i}]`;
      children.push({
        key: `[${i}]`, path: childPath, type: 'removed', depth: depth + 1,
        oldValue: formatValue(leftArr[i]),
        children: [], collapsed: false,
        hasChanges: true
      });
      hasChanges = true;
    }
  }

  // 剩余未匹配的：新增
  for (let j = 0; j < rightArr.length; j++) {
    if (!usedRight.has(j)) {
      const childPath = `${path}[${j}]`;
      children.push({
        key: `[${j}]`, path: childPath, type: 'added', depth: depth + 1,
        newValue: formatValue(rightArr[j]),
        children: [], collapsed: false,
        hasChanges: true
      });
      hasChanges = true;
    }
  }

  const type = hasChanges ? 'modified' : 'unchanged';
  return {
    key, path, type, depth,
    childCount: Math.max(leftArr.length, rightArr.length),
    children,
    collapsed: depth > 2 && !hasChanges,
    hasChanges
  };
}

/**
 * LCS 矩阵构建 — 支持对象和原始类型
 */
function buildLCSMatrix(left, right) {
  const m = left.length;
  const n = right.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (itemsEqual(left[i - 1], right[j - 1])) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  return dp;
}

function backtrackLCS(dp, left, right) {
  const result = [];
  let i = left.length, j = right.length;
  
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && itemsEqual(left[i - 1], right[j - 1])) {
      result.unshift({ type: 'match', leftIdx: i - 1, rightIdx: j - 1 });
      i--; j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      result.unshift({ type: 'insert', leftIdx: -1, rightIdx: j - 1 });
      j--;
    } else {
      result.unshift({ type: 'delete', leftIdx: i - 1, rightIdx: -1 });
      i--;
    }
  }
  return result;
}

function itemsEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== typeof b) return false;
  if (typeof a === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}

/**
 * 字符串级差异（短字符串字符级，长字符串词级）
 */
function diffStrings(oldStr, newStr) {
  if (oldStr === newStr) return null;
  
  // 短字符串：字符级
  if (oldStr.length < 50 && newStr.length < 50) {
    return charLevelDiff(oldStr, newStr);
  }
  
  // 长字符串：词级
  const oldWords = oldStr.split(/(\s+)/);
  const newWords = newStr.split(/(\s+)/);
  
  const dp = buildLCSMatrix(oldWords, newWords);
  const matches = backtrackLCS(dp, oldWords, newWords);
  
  const segments = [];
  for (const m of matches) {
    if (m.type === 'match') {
      segments.push({ text: oldWords[m.leftIdx], type: 'same' });
    } else if (m.type === 'delete') {
      segments.push({ text: oldWords[m.leftIdx], type: 'removed' });
    } else if (m.type === 'insert') {
      segments.push({ text: newWords[m.rightIdx], type: 'added' });
    }
  }
  
  return segments.length ? segments : null;
}

function charLevelDiff(a, b) {
  // 简化的最短编辑脚本
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) dp[i][j] = dp[i - 1][j - 1];
      else dp[i][j] = 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  
  const segments = [];
  let i = m, j = n;
  const temp = [];
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      temp.unshift({ text: a[i - 1], type: 'same' });
      i--; j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] <= dp[i - 1][j])) {
      temp.unshift({ text: b[j - 1], type: 'added' });
      j--;
    } else {
      temp.unshift({ text: a[i - 1], type: 'removed' });
      i--;
    }
  }
  
  // 合并连续同类型
  for (const seg of temp) {
    const last = segments[segments.length - 1];
    if (last && last.type === seg.type) {
      last.text += seg.text;
    } else {
      segments.push({ ...seg });
    }
  }
  
  return segments;
}

/**
 * 统计差异
 */
function countChanges(node) {
  const stats = { added: 0, removed: 0, changed: 0, unchanged: 0, modified: 0 };
  if (!node) return stats;
  
  function walk(n) {
    if (n.type === 'added') stats.added++;
    else if (n.type === 'removed') stats.removed++;
    else if (n.type === 'changed') stats.changed++;
    else if (n.type === 'unchanged') stats.unchanged++;
    else if (n.type === 'modified') stats.modified++;
    
    if (n.children) {
      for (const c of n.children) walk(c);
    }
  }
  
  walk(node);
  return stats;
}

/**
 * 扁平化差异树为列表（用于旧版渲染兼容）
 */
function flattenDiff(node, depth = 0) {
  const result = [];
  if (!node || node.type === 'unchanged') return result;
  
  if (node.type !== 'modified') {
    result.push({ ...node, depth });
  }
  
  if (node.children) {
    for (const child of node.children) {
      if (child.hasChanges || child.type !== 'unchanged') {
        result.push(...flattenDiff(child, depth + 1));
      }
    }
  }
  
  return result;
}

function sortedKeys(keys) {
  const arr = [...keys];
  // Sort: common keys first, then alphabetical
  const priority = ['id', 'name', 'type', 'version', 'status', 'data', 'message', 'code', 'key', 'value'];
  return arr.sort((a, b) => {
    const pa = priority.indexOf(a);
    const pb = priority.indexOf(b);
    if (pa !== -1 && pb !== -1) return pa - pb;
    if (pa !== -1) return -1;
    if (pb !== -1) return 1;
    return a.localeCompare(b);
  });
}

function isComplexType(val) {
  return typeof val === 'object' && val !== null;
}

function formatValue(val) {
  if (val === null) return 'null';
  if (val === undefined) return 'undefined';
  if (typeof val === 'string') return val;
  if (typeof val === 'object') {
    if (Array.isArray(val)) return `Array(${val.length})`;
    return `Object(${Object.keys(val).length})`;
  }
  return String(val);
}

function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function syntaxHighlight(json) {
  if (typeof json !== 'string') return escapeHtml(String(json));
  let html = escapeHtml(json);
  html = html.replace(/"((?:[^"\\]|\\.)*)"/g, (match) => {
    // If it looks like a key (followed by :)
    return `<span class="diff-string">${match}</span>`;
  });
  html = html.replace(/\b(-?\d+\.?\d*)\b/g, '<span class="diff-number">$1</span>');
  html = html.replace(/\b(true|false)\b/g, '<span class="diff-boolean">$1</span>');
  html = html.replace(/\bnull\b/g, '<span class="diff-null">null</span>');
  html = html.replace(/([{}[\]])/g, '<span class="diff-punctuation">$1</span>');
  return html;
}
