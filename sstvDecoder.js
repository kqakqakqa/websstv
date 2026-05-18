/**
 * SSTV 解码引擎 — 两层状态机
 *   第一层：freqs → patterns（纯序列识别）
 *   第二层：patterns → pixels（解码生成图片）
 * 导出: decodeSSTV
 */
import { visMap, freq_colorBlack, freq_colorWhite, freq_visBit_0, freq_visBit_1, getPatternMatchRule_sync } from './sstvModes.config.js';
import { audioToFreqs } from './audioToFreqs.js';
import { freqsToPatterns } from './freqsToPatterns.js';

// ═══════════════════════════════════════
// 第二层：patterns + 原始 freqs → pixels
// ═══════════════════════════════════════
function patternsToPixels(freqs, patterns, activeMode, visBitPatterns, lockMode) {
  const totalLines = activeMode.headerLines + (activeMode.visLines || activeMode.lines);
  let { compOrder, compMs } = getCompositionInfo(activeMode, activeMode.syncMs);
  let pixels = new Uint8ClampedArray(activeMode.cols * totalLines * 4);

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
  let compIdx = 0;
  let compStartTime = 0;
  let compActualStart = 0;   // comp 段第一个 color 点的实际时间
  let rowBufY = new Uint8Array(activeMode.cols);
  let rowBufCr = new Uint8Array(activeMode.cols);
  let rowBufCb = new Uint8Array(activeMode.cols);
  let firstSyncSeen = false;

  // 将当前累积的 comp 段写入 compPatterns（用实际时间范围）
  function flushComp() {
    if (compActualStart > 0) {
      const rawLabel = compOrder[compIdx];
      const displayLabel = rawLabel === 'C' ? (rowIdx % 2 === 0 ? 'Cr' : 'Cb') : rawLabel;
      compPatterns.push({
        t0: compActualStart,
        t1: compStartTime,  // 当前点时间作为结束
        type: 'comp',
        label: displayLabel,
        rowIdx,
        compIdx,
        key: `${rowIdx}_${compIdx}`
      });
      compActualStart = 0;
    }
  }

  for (const p of patterns) {
    const pType = p.type;
    if (pType.startsWith('leaderTone') || pType === 'break' || pType.startsWith('visStart') || pType.startsWith('visBit_') || pType.startsWith('visStop')) {
      continue;
    }

    if (pType === 'sync') {
      firstSyncSeen = true;
      const t0 = freqs[p.startIdx].time;
      const t1 = freqs[p.endIdx - 1].time;
      syncPatterns.push({ t0, t1, type: 'sync' });
      if (rowIdx < totalLines) {
        writeRowPixels(pixels, activeMode.cols, rowIdx, rowBufY, rowBufCr, rowBufCb, activeMode.format, ycrcb2rgb);
      }
      flushComp();
      compIdx = 0;
      rowIdx++;
      if (rowIdx >= totalLines) break;
      compStartTime = t1;
      continue;
    }

    if (pType === 'color') {
      if (!firstSyncSeen) continue;
      // 合并段：按 comp 边界拆分，每段附正确的 label
      for (let fi = p.startIdx; fi < p.endIdx; fi++) {
        const t0 = freqs[fi].time;
        const elapsedInComp = t0 - compStartTime;
        if (elapsedInComp >= compMs[compIdx]) {
          flushComp();
          compStartTime = t0;
          compIdx++;
          if (compIdx >= compOrder.length) {
            writeRowPixels(pixels, activeMode.cols, rowIdx, rowBufY, rowBufCr, rowBufCb, activeMode.format, ycrcb2rgb);
            compIdx = 0;
            rowIdx++;
          }
          if (rowIdx >= totalLines) break;
        }

        if (compActualStart === 0) {
          compActualStart = t0;
        }

        // 每个频点都记录所在 comp 的颜色段
        const rawLabel = compOrder[compIdx];
        const displayLabel = rawLabel === 'C' ? (rowIdx % 2 === 0 ? 'Cr' : 'Cb') : rawLabel;
        const lastCP = colorPatterns[colorPatterns.length - 1];
        if (lastCP && lastCP.label === displayLabel && lastCP.t1 === freqs[fi - 1]?.time) {
          lastCP.t1 = t0;
        } else {
          colorPatterns.push({ t0, t1: t0, type: 'color', label: displayLabel });
        }

        const val = Math.max(0, Math.min(255, Math.round((freqs[fi].freq - freq_colorBlack) / (freq_colorWhite - freq_colorBlack) * 255)));
        const bufInfo = resolveCompBuffer(compOrder[compIdx], rowIdx);
        const px = Math.floor((elapsedInComp / compMs[compIdx]) * activeMode.cols);
        if (px >= 0 && px < activeMode.cols) {
          if (bufInfo.target === 'Y') rowBufY[px] = val;
          else if (bufInfo.target === 'Cr') rowBufCr[px] = val;
          else if (bufInfo.target === 'Cb') rowBufCb[px] = val;
        }
      }
    }
  }

  // 最后一个未关闭的 comp 段
  flushComp();

  return { pixels, syncPatterns, compPatterns, colorPatterns, rowIdx };
}

export function decodeSSTV(samples, sr, mode, freqs, lockMode = false) {
  freqs = freqs || audioToFreqs(samples, sr);
  if (!freqs || freqs.length < 100) return null;

  // ── 第一层：freqs → patterns（已合并） ──
  const syncRule = getPatternMatchRule_sync(mode.syncMs);
  const { patterns, leaderTonePatterns, visBitPatterns } = freqsToPatterns(freqs, syncRule);

  // 解析 visCode
  let activeMode = mode;
  if (visBitPatterns.length >= 7) {
    const bits = visBitPatterns.map(p =>
      Math.abs(p.freq - freq_visBit_1) < Math.abs(p.freq - freq_visBit_0) ? 1 : 0
    );
    const dataBits = (bits[0] << 6) | (bits[1] << 5) | (bits[2] << 4) | (bits[3] << 3) | (bits[4] << 2) | (bits[5] << 1) | bits[6];
    const parityBit = bits[7] || 0;
    const finalVis = (dataBits << 1) | parityBit;
    const matchedModes = visMap.get(finalVis) || visMap.get(dataBits << 1);
    if (!lockMode && matchedModes && matchedModes.length > 0) {
      activeMode = matchedModes[0];
    }
  }

  // ── 第二层：patterns → pixels ──
  const { pixels, syncPatterns, compPatterns, colorPatterns, rowIdx } = patternsToPixels(freqs, patterns, activeMode, visBitPatterns, lockMode);

  const totalLines = activeMode.headerLines + (activeMode.visLines || activeMode.lines);

  // 构建 visOverlay
  const visOverlay = {
    leaderTonePatterns,
    visBitPatterns,
    leaderBreakPattern: null,
    visStartPattern: null,
    visStopPattern: null
  };
  for (const p of patterns) {
    if (p.type === 'break' && !visOverlay.leaderBreakPattern) {
      visOverlay.leaderBreakPattern = { t0: freqs[p.startIdx].time, t1: freqs[p.endIdx - 1].time, type: 'leaderBreak' };
    }
    if (p.type === 'visStart' && !visOverlay.visStartPattern) {
      visOverlay.visStartPattern = { t0: freqs[p.startIdx].time, t1: freqs[p.endIdx - 1].time, type: 'visStart' };
    }
    if (p.type === 'visStop' && !visOverlay.visStopPattern) {
      visOverlay.visStopPattern = { t0: freqs[p.startIdx].time, t1: freqs[p.endIdx - 1].time, type: 'visStop' };
    }
  }

  return {
    pixels,
    width: activeMode.cols,
    height: totalLines,
    syncPatterns,
    compPatterns,
    colorPatterns,
    visOverlay,
    annotation: patterns,
    autoDetectedMode: activeMode
  };
}

// ═══════════════════════════════════════════
// 4. 辅助功能 (保持原结构)
// ═══════════════════════════════════════════

function getCompositionInfo(mode, syncMs) {
  const { format: fmt, porchMs = 0, gapMs = 0, compMs } = mode;

  if (fmt === 'YCrCb-420' || fmt === 'YCrCb-422') {
    const isRobot = !!mode.robotYC;
    const labels = compMs.map((_, i) => i === 0 ? 'Y' : (isRobot ? 'C' : (i === 1 ? 'Cr' : 'Cb')));
    return {
      compOrder: labels,
      compMs: [...compMs],
      compGapMs: labels.map((_, i) => i === (isRobot ? 0 : labels.length - 1) ? 0 : gapMs),
      prepadMs: syncMs + porchMs
    };
  }

  const FORMATS = {
    'BW': { order: ['Y'], gapFn: () => 0, prepad: () => syncMs + porchMs },
    'RGB': { order: (m) => (m.order || 'RGB').split(''), gapFn: () => gapMs, prepad: () => syncMs + porchMs },
    'RGB-scottie': { order: ['G', 'B', 'R'], gapFn: (i) => i === 1 ? syncMs + gapMs : i === 0 ? gapMs : 0, prepad: () => gapMs },
    'RGB-sc1': { order: (m) => (m.order || 'GBR').split(''), gapFn: () => 0, prepad: () => syncMs },
    'YCrCb-PD': { order: ['Y1', 'Cr', 'Cb', 'Y2'], gapFn: () => 0, prepad: () => syncMs }
  };

  const spec = FORMATS[fmt] || { order: ['Y'], gapFn: () => 0, prepad: () => syncMs + porchMs };
  const order = typeof spec.order === 'function' ? spec.order(mode) : spec.order;

  return {
    compOrder: order,
    compMs: order.map((_, i) => compMs[i] || compMs[0]),
    compGapMs: order.map((_, i) => spec.gapFn(i)),
    prepadMs: spec.prepad()
  };
}

function resolveCompBuffer(compLabel, rowIdx) {
  const MAP = {
    'R': { target: 'Y', overlayLabel: 'R' },
    'G': { target: 'Cr', overlayLabel: 'G' },
    'B': { target: 'Cb', overlayLabel: 'B' },
    'Y': { target: 'Y', overlayLabel: 'Y' },
    'Y1': { target: 'Y', overlayLabel: 'Y1' },
    'Y2': { target: 'Y', overlayLabel: 'Y2' },
    'Cr': { target: 'Cr', overlayLabel: 'Cr' },
    'Cb': { target: 'Cb', overlayLabel: 'Cb' },
    'C': { target: rowIdx % 2 === 0 ? 'Cr' : 'Cb', overlayLabel: rowIdx % 2 === 0 ? 'Cr' : 'Cb' }
  };
  return MAP[compLabel] || { target: 'Y', overlayLabel: compLabel };
}

function writeRowPixels(pixels, cols, rowIdx, rowBufY, rowBufCr, rowBufCb, format, ycrcb2rgb) {
  const isBW = format === 'BW';
  const isRGB = format === 'RGB' || format === 'RGB-scottie' || format === 'RGB-sc1';
  const isYC = format === 'YCrCb-420' || format === 'YCrCb-422' || format === 'YCrCb-PD';

  for (let x = 0; x < cols; x++) {
    const idx = (rowIdx * cols + x) * 4;
    if (isBW) {
      pixels[idx] = pixels[idx + 1] = pixels[idx + 2] = rowBufY ? rowBufY[x] : 0;
    } else if (isRGB) {
      pixels[idx] = rowBufY ? rowBufY[x] : 0;
      pixels[idx + 1] = rowBufCr ? rowBufCr[x] : 0;
      pixels[idx + 2] = rowBufCb ? rowBufCb[x] : 0;
    } else if (isYC) {
      const [r, g, b] = ycrcb2rgb(rowBufY ? rowBufY[x] : 0, rowBufCr ? rowBufCr[x] : 128, rowBufCb ? rowBufCb[x] : 128);
      pixels[idx] = r; pixels[idx + 1] = g; pixels[idx + 2] = b;
    } else {
      pixels[idx] = pixels[idx + 1] = pixels[idx + 2] = rowBufY ? rowBufY[x] : 0;
    }
    pixels[idx + 3] = 255;
  }
}