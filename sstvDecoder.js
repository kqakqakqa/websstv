/**
 * SSTV 解码引擎 — 两层状态机
 *   第一层：freqs → patterns（纯序列识别）
 *   第二层：patterns → pixels（解码生成图片）
 * 导出: decodeSSTV
 */
import { visMap, freq_colorBlack, freq_colorWhite, patterns as patternDefs } from './sstvModes.config.js';
import { audioToFreqs } from './audioToFreqs.js';
import { freqsToPatterns } from './freqsToPatterns.js';

// 解析 color 的 layout 数组
// layout 支持: "newLine", "crossNextLine", "crossPrevLine", "crossCol"
// 返回 { newline: boolean, crossNext: boolean, crossPrev: boolean, scaleW: 1|2 }
function parseLayout(layoutArr) {
  let newline = false, crossNext = false, crossPrev = false, scaleW = 1;
  if (layoutArr) {
    for (const item of layoutArr) {
      if (item === 'newLine') newline = true;
      if (item === 'crossNextLine') crossNext = true;
      if (item === 'crossPrevLine') crossPrev = true;
      if (item === 'crossCol') scaleW = 2;
    }
  }
  return { newline, crossNext, crossPrev, scaleW };
}

// 从 mode.sequence 扁平化提取颜色分量顺序和参数
function extractModeColorInfo(mode) {
  const colorSteps = [];
  function walk(seq) {
    for (const step of seq) {
      if (step.type === 'color') {
        const { newline, crossNext, crossPrev, scaleW } = parseLayout(step.layout);
        colorSteps.push({ channel: step.color, newline, crossNext, crossPrev, scaleW, duration: step.duration, rawTag: step.color });
      } else if (step.type === 'loop') {
        walk(step.sequence);
      }
    }
  }
  walk(mode.sequence);
  return colorSteps;
}

// 从 colorSteps 推断 format
function inferFormat(colorSteps) {
  const channels = colorSteps.map(s => s.channel);
  const hasY = channels.includes('Y');
  const hasCr = channels.includes('Cr');
  const hasCb = channels.includes('Cb');
  const hasR = channels.includes('R');
  const hasG = channels.includes('G');
  const hasB = channels.includes('B');
  if (hasCr && hasCb && hasY) return 'YCrCb';
  if (hasR && hasG && hasB) {
    if (channels.indexOf('G') < channels.indexOf('R')) return 'RGB-scottie';
    return 'RGB';
  }
  if (hasY && !hasCr && !hasCb && !hasR && !hasG && !hasB) return 'BW';
  return 'RGB';
}

// ═══════════════════════════════════════
// 第二层：patterns + 原始 freqs → pixels
// ═══════════════════════════════════════
// 核心思路：
//   从 config 的 sequence 中提取理论 colorSteps 顺序（扁平化，去掉 sync/porch 等非 color 段）。
//   遍历 freqsToPatterns 产出的 patterns，每个 color pattern 对应理论序列中的一个 colorStep。
//   按理论 duration 确定列数（stepCols = cols / scaleW），pattern 实际数据长了截断、短了留黑(0)。
//   换行由 color tag 的 _newline 后缀控制：遇到带 _newline 的 color 时先 writeRow 再填充。
//   scaleH=2 的颜色分量（如 Cr_2w2h）：解码时写入当前行，同时把数据暂存到 pending，在新行创建时再写入下一行。
function patternsToPixels(freqs, patterns, activeMode) {
  const totalLines = activeMode.lines;
  const cols = activeMode.cols;
  const colorSteps = extractModeColorInfo(activeMode);
  const format = inferFormat(colorSteps);
  let pixels = new Uint8ClampedArray(cols * totalLines * 4);

  const syncPatterns = [];
  const compPatterns = [];
  const colorPatterns = [];

  const ycrcb2rgb = (yy, cr, cb) => {
    const cr2 = cr - 128, cb2 = cb - 128;
    return [
      Math.max(0, Math.min(255, Math.round(yy + 1.402 * cr2))),
      Math.max(0, Math.min(255, Math.round(yy - 0.344136 * cb2 - 0.714136 * cr2))),
      Math.max(0, Math.min(255, Math.round(yy + 1.772 * cb2)))
    ];
  };

  let rowIdx = 0;
  // colorStepIndex: 当前消费到理论 colorSteps 序列的哪个位置（跨行不重置，全局递增）
  let colorStepIndex = 0;
  let rowBufY = new Uint8Array(cols);
  let rowBufCr = new Uint8Array(cols);
  let rowBufCb = new Uint8Array(cols);
  // 上一行的行缓冲区（供 crossPrevLine 回写）
  let prevRowBufY = null;
  let prevRowBufCr = null;
  let prevRowBufCb = null;
  // crossNextLine 暂存：当前行解码时暂存，在 doNewline 时写入下一行
  let pendingNextY = null;
  let pendingNextCr = null;
  let pendingNextCb = null;
  // crossPrevLine 是否修改了 prevRowBuf（需要 rewritePrevRow）
  let prevRowDirty = false;
  let firstSyncSeen = false;

  function writeRow() {
    if (!firstSyncSeen) return;
    if (rowIdx >= totalLines) return;
    for (let x = 0; x < cols; x++) {
      const idx = (rowIdx * cols + x) * 4;
      if (format === 'BW') {
        pixels[idx] = pixels[idx + 1] = pixels[idx + 2] = rowBufY[x];
      } else if (format === 'RGB' || format === 'RGB-scottie') {
        pixels[idx] = rowBufY[x];
        pixels[idx + 1] = rowBufCr[x];
        pixels[idx + 2] = rowBufCb[x];
      } else if (format === 'YCrCb') {
        const [r, g, b] = ycrcb2rgb(rowBufY[x], rowBufCr[x] || 128, rowBufCb[x] || 128);
        pixels[idx] = r; pixels[idx + 1] = g; pixels[idx + 2] = b;
      }
      pixels[idx + 3] = 255;
    }
  }

  // 重新写入上一行（crossPrevLine 更新了 prevRowBuf 后调用）
  function rewritePrevRow() {
    if (rowIdx === 0) return;
    const prevRow = rowIdx - 1;
    for (let x = 0; x < cols; x++) {
      const idx = (prevRow * cols + x) * 4;
      if (format === 'BW') {
        pixels[idx] = pixels[idx + 1] = pixels[idx + 2] = prevRowBufY[x];
      } else if (format === 'RGB' || format === 'RGB-scottie') {
        pixels[idx] = prevRowBufY[x];
        pixels[idx + 1] = prevRowBufCr[x];
        pixels[idx + 2] = prevRowBufCb[x];
      } else if (format === 'YCrCb') {
        const [r, g, b] = ycrcb2rgb(prevRowBufY[x], prevRowBufCr[x] || 128, prevRowBufCb[x] || 128);
        pixels[idx] = r; pixels[idx + 1] = g; pixels[idx + 2] = b;
      }
      pixels[idx + 3] = 255;
    }
  }

  function doNewline() {
    writeRow();
    // crossPrevLine 修改了上一行，重新渲染
    if (prevRowDirty) {
      rewritePrevRow();
      prevRowDirty = false;
    }
    rowIdx++;
    // 保存当前行作为 prevRowBuf（供后续 crossPrevLine 回写）
    prevRowBufY = new Uint8Array(rowBufY);
    prevRowBufCr = new Uint8Array(rowBufCr);
    prevRowBufCb = new Uint8Array(rowBufCb);
    // 清空当前行缓冲区，为下一行做准备
    rowBufY.fill(0);
    rowBufCr.fill(128);
    rowBufCb.fill(128);
    // 把 crossNextLine 暂存的数据写入新行（下一行）
    if (rowIdx < totalLines) {
      if (pendingNextY) {
        for (let x = 0; x < cols; x++) if (pendingNextY[x]) rowBufY[x] = pendingNextY[x];
        pendingNextY = null;
      }
      if (pendingNextCr) {
        for (let x = 0; x < cols; x++) if (pendingNextCr[x]) rowBufCr[x] = pendingNextCr[x];
        pendingNextCr = null;
      }
      if (pendingNextCb) {
        for (let x = 0; x < cols; x++) if (pendingNextCb[x]) rowBufCb[x] = pendingNextCb[x];
        pendingNextCb = null;
      }
    }
  }

  // 用理论 duration 解析一个 color pattern，填充到当前行的对应分量缓冲区
  // 以像素列为基准：每个像素列对应一个时间窗口 [t_start + px*dur/stepCols, t_start + (px+1)*dur/stepCols)，
  // 落入该窗口的采样点取平均；若窗口内无采样点，用最近邻采样点。
  function fillColorFromPattern(p, cs) {
    const stepDur = cs.duration;
    const stepCols = Math.floor(cols / cs.scaleW);
    const ch = cs.channel;
    const colorStartTime = freqs[p.startIdx].time; // pattern 的实际起始时间

    // 收集该 pattern 内所有频点的 (time, freq)
    const points = [];
    for (let fi = p.startIdx; fi < p.endIdx; fi++) {
      points.push({ t: freqs[fi].time, freq: freqs[fi].freq });
    }
    if (points.length === 0) return;

    const freqToVal = (freq) => Math.max(0, Math.min(255, Math.round((freq - freq_colorBlack) / (freq_colorWhite - freq_colorBlack) * 255)));

    // 决定写入哪个行缓冲区
    function getBuf(channel) {
      if (channel === 'Y' || channel === 'R') return rowBufY;
      if (channel === 'Cr' || channel === 'G') return rowBufCr;
      if (channel === 'Cb' || channel === 'B') return rowBufCb;
      return null;
    }

    // crossPrevLine 时写入上一行缓冲区
    function getPrevBuf(channel) {
      if (channel === 'Y' || channel === 'R') return prevRowBufY;
      if (channel === 'Cr' || channel === 'G') return prevRowBufCr;
      if (channel === 'Cb' || channel === 'B') return prevRowBufCb;
      return null;
    }

    // 为每个像素列计算值
    for (let px = 0; px < stepCols; px++) {
      const winStart = colorStartTime + (px / stepCols) * stepDur;
      const winEnd = colorStartTime + ((px + 1) / stepCols) * stepDur;

      // 找到落入窗口 [winStart, winEnd) 的采样点
      let sum = 0, cnt = 0;
      // points 按时间有序，用二分找起始位置
      let lo = 0, hi = points.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid].t < winStart) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < points.length && points[i].t < winEnd; i++) {
        sum += points[i].freq;
        cnt++;
      }

      let val;
      if (cnt > 0) {
        val = freqToVal(sum / cnt);
      } else {
        // 窗口内无采样点，找最近邻
        let nearestFreq;
        if (lo === 0) {
          nearestFreq = points[0].freq;
        } else if (lo >= points.length) {
          nearestFreq = points[points.length - 1].freq;
        } else {
          const distPrev = winStart - points[lo - 1].t;
          const distNext = points[lo].t - winStart;
          nearestFreq = distPrev <= distNext ? points[lo - 1].freq : points[lo].freq;
        }
        val = freqToVal(nearestFreq);
      }

      // 当前行
      const bufCur = getBuf(ch);
      if (bufCur) {
        bufCur[px * cs.scaleW] = val;
        if (cs.scaleW === 2 && px * 2 + 1 < cols) bufCur[px * 2 + 1] = val;
      }

      // crossNextLine: 暂存到 pendingNext，在下次 doNewline 时写入下一行
      if (cs.crossNext) {
        let pendingNext;
        if (ch === 'Y' || ch === 'R') { if (!pendingNextY) pendingNextY = new Uint8Array(cols); pendingNext = pendingNextY; }
        else if (ch === 'Cr' || ch === 'G') { if (!pendingNextCr) pendingNextCr = new Uint8Array(cols); pendingNext = pendingNextCr; }
        else if (ch === 'Cb' || ch === 'B') { if (!pendingNextCb) pendingNextCb = new Uint8Array(cols); pendingNext = pendingNextCb; }
        if (pendingNext) {
          pendingNext[px * cs.scaleW] = val;
          if (cs.scaleW === 2 && px * 2 + 1 < cols) pendingNext[px * 2 + 1] = val;
        }
      }

      // crossPrevLine: 写入上一行缓冲区（之后 rewritePrevRow 重新渲染上一行）
      if (cs.crossPrev) {
        const bufPrev = getPrevBuf(ch);
        if (bufPrev) {
          bufPrev[px * cs.scaleW] = val;
          if (cs.scaleW === 2 && px * 2 + 1 < cols) bufPrev[px * 2 + 1] = val;
          prevRowDirty = true;
        }
      }
    }
  }

  for (const p of patterns) {
    const pName = p.type;
    // 跳过 VIS/leader 相关
    if (pName.startsWith('leader') || pName.startsWith('visStart') || pName.startsWith('visBit_') || pName.startsWith('visStop') || pName === 'match') {
      continue;
    }

    if (!pName.startsWith('color')) {
      // 非 color 段（sync/porch/gap）→ 记录 overlay 信息，但不触发换行
      const t0 = freqs[p.startIdx].time;
      const t1 = freqs[p.endIdx - 1].time;
      if (firstSyncSeen) {
        const overlayName = pName === 'gap' ? 'gap' : 'sync';
        let segFreqSum = 0, segCount = 0;
        for (let fi = p.startIdx; fi < p.endIdx; fi++) { segFreqSum += freqs[fi].freq; segCount++; }
        const segAvgFreq = segCount > 0 ? segFreqSum / segCount : 1200;
        syncPatterns.push({ t0, t1, name: overlayName, style: patternDefs.sync.displayStyle, freqInfo: { freq: segAvgFreq } });
      }
      firstSyncSeen = true;
      continue;
    }

    // color 段
    if (!firstSyncSeen) continue;
    if (rowIdx >= totalLines) break;
    if (colorStepIndex >= colorSteps.length) {
      // 理论序列已经消费完，剩余 color pattern 跳过
      continue;
    }

    const cs = colorSteps[colorStepIndex];

    // 带 _newline 的 color：先换行再填充
    if (cs.newline) {
      doNewline();
      if (rowIdx >= totalLines) break;
    }

    // 用于 overlay 的 comp 段
    const compT0 = freqs[p.startIdx].time;
    compPatterns.push({
      t0: compT0,
      t1: freqs[p.endIdx - 1].time,
      type: 'comp',
      label: cs.rawTag,
      rowIdx,
      compIdx: colorStepIndex
    });

    // 按理论 duration 解析 color pattern
    fillColorFromPattern(p, cs);

    // color overlay
    const csStyle = patternDefs['color_' + cs.channel]?.displayStyle || null;
    colorPatterns.push({
      t0: compT0,
      t1: freqs[p.endIdx - 1].time,
      name: 'color',
      label: cs.channel,
      style: csStyle,
      freqInfo: { freqThreshold: [freq_colorBlack, freq_colorWhite] }
    });

    colorStepIndex++;
    // 理论序列消费完一轮后回绕（用于 loop 重复）
    if (colorStepIndex >= colorSteps.length) {
      colorStepIndex = 0;
    }
  }

  // 最后一行
  writeRow();

  return { pixels, syncPatterns, compPatterns, colorPatterns, rowIdx: Math.min(rowIdx + 1, totalLines) };
}

export function decodeSSTV(samples, sr, mode, freqs, lockMode = false) {
  freqs = freqs || audioToFreqs(samples, sr);
  if (!freqs || freqs.length < 100) return null;

  // ── 第一层：freqs → patterns ──
  const { patterns } = freqsToPatterns(freqs, mode);

  // 从 patterns 提取 visCode
  let activeMode = mode;
  const visCode = extractVisCodeFromPatterns(patterns, freqs);
  if (visCode != null) {
    const matchedModes = visMap.get(visCode);
    if (!lockMode && matchedModes && matchedModes.length > 0) {
      activeMode = matchedModes[0];
    }
  }

  // 如果 auto-detected mode 和传入不同，重新跑第一层
  if (activeMode !== mode) {
    const { patterns: p2 } = freqsToPatterns(freqs, activeMode);
    const result = patternsToPixels(freqs, p2, activeMode);
    return buildResult(freqs, result, activeMode, p2);
  }

  // ── 第二层：patterns → pixels ──
  const result = patternsToPixels(freqs, patterns, activeMode);
  return buildResult(freqs, result, activeMode, patterns);
}

// 从 patterns 提取 VIS code（7位数据 + 1位校验，返回 8位整数）
function extractVisCodeFromPatterns(patterns, freqs) {
  const visBits = patterns.filter(p => p.type === 'visBit_0' || p.type === 'visBit_1').sort((a, b) => (a.bitIdx ?? 0) - (b.bitIdx ?? 0));
  if (visBits.length < 7) return null;
  const bits = visBits.map(p => p.type === 'visBit_0' ? 0 : 1);
  const dataBits = (bits[0] << 6) | (bits[1] << 5) | (bits[2] << 4) | (bits[3] << 3) | (bits[4] << 2) | (bits[5] << 1) | bits[6];
  const parityBit = bits[7] || 0;
  return (dataBits << 1) | parityBit;
}

function buildResult(freqs, result, activeMode, patterns) {
  // 从 patterns 构建 visOverlay（供 UI 叠加层渲染）
  const visOverlay = buildVisOverlayFromPatterns(patterns, freqs);

  return {
    pixels: result.pixels,
    width: activeMode.cols,
    height: activeMode.lines,
    syncPatterns: result.syncPatterns,
    compPatterns: result.compPatterns,
    colorPatterns: result.colorPatterns,
    visOverlay,
    annotation: patterns,
    autoDetectedMode: activeMode
  };
}

function buildVisOverlayFromPatterns(patterns, freqs) {
  const matchPatterns = [];   // type=match: leaderTone/leaderBreak/visStart/visStop/sync/gap
  const visPatterns = [];     // type=vis: visBit_0/visBit_1
  const overlay = { matchPatterns, visPatterns };

  for (const p of patterns) {
    const t0 = freqs[p.startIdx]?.time;
    const t1 = freqs[p.endIdx - 1]?.time;
    if (t0 == null || t1 == null) continue;

    if (p.type === 'leaderTone') {
      matchPatterns.push({ t0, t1, name: 'leaderTone', style: patternDefs.leaderTone.displayStyle, freqInfo: { freq: patternDefs.leaderTone.freq } });
    } else if (p.type === 'leaderBreak') {
      matchPatterns.push({ t0, t1, name: 'leaderBreak', style: patternDefs.leaderBreak.displayStyle, freqInfo: { freq: patternDefs.leaderBreak.freq } });
    } else if (p.type === 'visStart') {
      matchPatterns.push({ t0, t1, name: 'visStart', style: patternDefs.visStart.displayStyle, freqInfo: { freq: patternDefs.visStart.freq } });
    } else if (p.type === 'visStop') {
      matchPatterns.push({ t0, t1, name: 'visStop', style: patternDefs.visStop.displayStyle, freqInfo: { freq: patternDefs.visStop.freq } });
    } else if (p.type === 'visBit_0' || p.type === 'visBit_1') {
      visPatterns.push({
        t0, t1, name: p.type, freq: p.freq, bitIdx: p.bitIdx,
        style: p.type === 'visBit_1' ? patternDefs.visBit_1.displayStyle : patternDefs.visBit_0.displayStyle,
        freqInfo: { freq: p.type === 'visBit_1' ? patternDefs.visBit_1.freq : patternDefs.visBit_0.freq }
      });
    } else if (p.type === 'sync' || p.type === 'gap') {
      // 使用 freqsToPatterns 中存储的目标 freqInfo（理想频率范围），而非实际测量频率
      const fi = p.freqInfo || {};
      matchPatterns.push({ t0, t1, name: p.type, style: patternDefs.sync.displayStyle, freqInfo: fi });
    }
  }

  return overlay;
}