/**
 * 第二层：patterns + 原始 freqs → pixels
 * 导出: patternsToPixels
 */
import { freq_colorBlack, freq_colorWhite, patterns as patternDefs } from './sstvModes.config.js';

// 从 mode.sequence 提取颜色分量的循环节（扁平化，保留 layout）
function extractColorCycle(mode) {
  const steps = [];
  function walk(seq) {
    for (const s of seq) {
      if (s.type === 'color') steps.push(s);
      else if (s.type === 'loop') walk(s.sequence);
    }
  }
  walk(mode.sequence);
  return steps;
}

function patternsToPixels(freqs, patterns, activeMode) {
  const totalLines = activeMode.lines;
  const cols = activeMode.cols;

  // ── 第一步：只留 color pattern ──
  const colorPatterns = patterns.filter(p => p.type === 'color');
  console.log('[patternsToPixels] 总 patterns:', patterns.length, 'color patterns:', colorPatterns.length);
  if (colorPatterns.length > 0) {
    console.log('[patternsToPixels] 前3个 color pattern:', colorPatterns.slice(0, 3).map(p => p.type + ':' + p.color));
  }

  // ── 第二步：按 config 循环节标记 ──
  const cycle = extractColorCycle(activeMode);
  console.log('[patternsToPixels] cycle 长度:', cycle.length, 'steps:', cycle.map(s => s.color + (s.layout?.includes('newLine') ? '(NL)' : '')));
  const tagged = colorPatterns.map((p, i) => ({
    ...p,
    step: cycle[i % cycle.length]
  }));

  // ── 第三步：准备输出二维数组 rawRows[rowIdx] = { Y?, Cr?, Cb?, R?, G?, B? } ──
  const rawRows = [];

  // ── 第四步：遍历填值 ──
  let rowIdx = -1;
  let processedCount = 0;
  let skippedNewlineBeforeFirst = 0;
  const freqToVal = (f) => Math.max(0, Math.min(255, Math.round((f - freq_colorBlack) / (freq_colorWhite - freq_colorBlack) * 255)));

  // 提取 pattern 时间段内的频率采样点
  function getPoints(p) {
    const pts = [];
    for (let i = p.startIdx; i < p.endIdx; i++) pts.push({ t: freqs[i].time, freq: freqs[i].freq });
    return pts;
  }

  // 按时间窗口对 col 取频率均值
  function sampleColumn(pts, tStart, dur, col, totalCols) {
    const winStart = tStart + (col / totalCols) * dur;
    const winEnd = tStart + ((col + 1) / totalCols) * dur;
    let sum = 0, cnt = 0;
    for (const pt of pts) {
      if (pt.t >= winStart && pt.t < winEnd) { sum += pt.freq; cnt++; }
    }
    if (cnt > 0) return freqToVal(sum / cnt);
    // 无采样点时取最近点
    let nearest = pts[0]?.freq ?? 0;
    let minDist = Infinity;
    for (const pt of pts) {
      const d = Math.abs(pt.t - (winStart + winEnd) / 2);
      if (d < minDist) { minDist = d; nearest = pt.freq; }
    }
    return freqToVal(nearest);
  }

  // 获取或创建一行的 channel 数组
  function getChan(row, ch) {
    if (!row[ch]) row[ch] = new Uint8Array(cols);
    return row[ch];
  }

  // 确保行存在
  function ensureRow(i) {
    while (rawRows.length <= i) rawRows.push({});
    return rawRows[i];
  }

  for (const p of tagged) {
    const step = p.step;
    const ch = step.color;
    const layout = step.layout || [];
    const dur = step.duration;
    const pts = getPoints(p);
    if (pts.length === 0) continue;

    // 换行逻辑
    if (layout.includes('newLine')) {
      rowIdx++;
      if (rowIdx >= totalLines) break;
      if (processedCount === 0) {
        // 第一个 newLine 之前的 pattern 属于第0行
      }
    }
    if (rowIdx < 0) {
      // 第一个 color pattern 没有 newLine（比如 RGB 模式的第一个分量），默认在第0行
      rowIdx = 0;
      if (!layout.includes('newLine')) skippedNewlineBeforeFirst++;
    }
    const row = ensureRow(rowIdx);

    // 跨列（scaleW: crossCol）
    const scaleW = layout.includes('crossCol') ? 2 : 1;
    const stepCols = Math.floor(cols / scaleW);

    const tStart = freqs[p.startIdx].time;

    if (processedCount < 3) {
      const val0 = sampleColumn(pts, tStart, dur, 0, stepCols);
      const valMid = stepCols > 1 ? sampleColumn(pts, tStart, dur, Math.floor(stepCols / 2), stepCols) : val0;
      console.log(`[patternsToPixels] #${processedCount} color=${p.color} ch=${ch} row=${rowIdx} layout=[${layout}] dur=${dur} stepCols=${stepCols} pts=${pts.length} val0=${val0} valMid=${valMid}`);
    }
    processedCount++;

    const buf = getChan(row, ch);
    for (let px = 0; px < stepCols; px++) {
      const val = sampleColumn(pts, tStart, dur, px, stepCols);
      buf[px * scaleW] = val;
      if (scaleW === 2 && px * 2 + 1 < cols) buf[px * 2 + 1] = val;
    }

    // crossNextLine
    if (layout.includes('crossNextLine') && rowIdx + 1 < totalLines) {
      const nextRow = ensureRow(rowIdx + 1);
      const nextBuf = getChan(nextRow, ch);
      for (let px = 0; px < stepCols; px++) {
        const val = sampleColumn(pts, tStart, dur, px, stepCols);
        nextBuf[px * scaleW] = val;
        if (scaleW === 2 && px * 2 + 1 < cols) nextBuf[px * 2 + 1] = val;
      }
    }

    // crossPrevLine
    if (layout.includes('crossPrevLine') && rowIdx - 1 >= 0) {
      const prevRow = ensureRow(rowIdx - 1);
      const prevBuf = getChan(prevRow, ch);
      for (let px = 0; px < stepCols; px++) {
        const val = sampleColumn(pts, tStart, dur, px, stepCols);
        prevBuf[px * scaleW] = val;
        if (scaleW === 2 && px * 2 + 1 < cols) prevBuf[px * 2 + 1] = val;
      }
    }
  }

  console.log('[patternsToPixels] 处理完毕: processedCount=', processedCount, 'rawRows.length=', rawRows.length, 'rowIdx=', rowIdx, 'skippedNewlineBeforeFirst=', skippedNewlineBeforeFirst);

  // ── 第五步：检测分量类型，转换为 RGBA ──
  const sampleRow = rawRows.find(r => r && Object.keys(r).length > 0) || {};
  const keys = Object.keys(sampleRow);
  console.log('[patternsToPixels] sampleRow keys:', keys);
  const hasY = keys.includes('Y'), hasCr = keys.includes('Cr'), hasCb = keys.includes('Cb');
  const hasR = keys.includes('R'), hasG = keys.includes('G'), hasB = keys.includes('B');
  console.log('[patternsToPixels] hasY:', hasY, 'hasCr:', hasCr, 'hasCb:', hasCb, 'hasR:', hasR, 'hasG:', hasG, 'hasB:', hasB);

  // 抽检几个像素值
  if (rawRows.length > 0) {
    const r0 = rawRows[0];
    const sampleCh = Object.keys(r0 || {})[0];
    if (sampleCh && r0[sampleCh]) {
      const arr = r0[sampleCh];
      const nonZero = arr.filter(v => v > 0).length;
      console.log(`[patternsToPixels] 第0行 ${sampleCh}: 非零像素 ${nonZero}/${arr.length}, 前10值: [${Array.from(arr.slice(0, 10))}]`);
    }
  }

  const pixels = new Uint8ClampedArray(cols * totalLines * 4);

  for (let y = 0; y < rawRows.length && y < totalLines; y++) {
    const row = rawRows[y] || {};
    for (let x = 0; x < cols; x++) {
      const idx = (y * cols + x) * 4;
      let r = 0, g = 0, b = 0;

      if (hasY && hasCr && hasCb) {
        const yy = row.Y?.[x] ?? 0;
        const cr = row.Cr?.[x] ?? 128;
        const cb = row.Cb?.[x] ?? 128;
        const cr2 = cr - 128, cb2 = cb - 128;
        r = Math.max(0, Math.min(255, Math.round(yy + 1.402 * cr2)));
        g = Math.max(0, Math.min(255, Math.round(yy - 0.344136 * cb2 - 0.714136 * cr2)));
        b = Math.max(0, Math.min(255, Math.round(yy + 1.772 * cb2)));
      } else if (hasR && hasG && hasB) {
        r = row.R?.[x] ?? 0;
        g = row.G?.[x] ?? 0;
        b = row.B?.[x] ?? 0;
      } else if (hasY && !hasCr && !hasCb) {
        const v = row.Y?.[x] ?? 0;
        r = g = b = v;
      }

      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
      pixels[idx + 3] = 255;
    }
  }

  return { pixels, rowIdx: Math.min(rawRows.length, totalLines) };
}

export { patternsToPixels };

