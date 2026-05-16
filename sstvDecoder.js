/**
 * SSTV 解码引擎 — 纯解析逻辑，无 DOM 依赖
 * 导出: decodeSSTV
 */
import { visMap, freq_sync, freq_black, freq_white, freq_leader, freq_VIS_bit_0, freq_VIS_bit_1 } from './sstvModes.config.js';
import { audioToFreqs } from './freqAnalyzer.js';

// 检查从当前索引开始的频率是否匹配目标关键序列
function checkSequence(freqs, startIdx, targetFreq, tolerance, minDurationMs) {
  if (startIdx >= freqs.length) return false;
  const startTime = freqs[startIdx].time;
  let i = startIdx;
  while (i < freqs.length && Math.abs(freqs[i].freq - targetFreq) <= tolerance) {
    if (freqs[i].time - startTime >= minDurationMs) return true;
    i++;
  }
  return false;
}

/**
 * 解码 SSTV 图片 (基于状态机与流式时间指针)
 */
export function decodeSSTV(samples, sr, mode, freqs) {
  freqs = freqs || audioToFreqs(samples, sr);
  if (!freqs || freqs.length < 100) return null;

  const { headerLines = 0, visLines, lines, cols, syncMs = 0, format } = mode;
  const totalLines = headerLines + (visLines || lines);

  const { compOrder, compMs, compGapMs } = getCompositionInfo(mode, syncMs);
  const pixels = new Uint8ClampedArray(cols * totalLines * 4);
  const syncSegments = [];
  const overlaySegments = [];

  const ycrcb2rgb = (yy, cr, cb) => {
    const cr2 = cr - 128, cb2 = cb - 128;
    return [
      Math.max(0, Math.min(255, Math.round(yy + 1.402 * cr2))),
      Math.max(0, Math.min(255, Math.round(yy - 0.344136 * cb2 - 0.714136 * cr2))),
      Math.max(0, Math.min(255, Math.round(yy + 1.772 * cb2)))
    ];
  };

  // 状态机核心控制变量
  let state = 'SEARCH_LEADER'; // SEARCH_LEADER, DECODE_LINES
  let rowIdx = 0;
  let compIdx = 0;
  let compStartTime = 0;

  // 行颜色缓存
  const rowBufY = new Uint8Array(cols);
  const rowBufCr = new Uint8Array(cols);
  const rowBufCb = new Uint8Array(cols);

  let i = 0;
  while (i < freqs.length) {
    const current = freqs[i];

    // 1. 任何状态下检测到持续的 Leader 信号 -> 视为新图像/强切入，重置状态机
    if (checkSequence(freqs, i, freq_leader, 150, 100)) {
      while (i < freqs.length && Math.abs(freqs[i].freq - freq_leader) <= 150) i++;

      // 跳过 VIS 传输编码耗时 (标准约 300ms)
      const visStartT = freqs[Math.min(i, freqs.length - 1)].time;
      while (i < freqs.length && freqs[i].time - visStartT < 300) i++;

      state = 'DECODE_LINES';
      rowIdx = 0;
      compIdx = 0;
      compStartTime = freqs[Math.min(i, freqs.length - 1)].time;
      continue;
    }

    if (state === 'DECODE_LINES') {
      // 2. 检测行同步信号 (Sync Pulse) -> 手动对齐并换行
      if (syncMs > 0 && checkSequence(freqs, i, freq_sync, 150, syncMs * 0.4)) {
        const syncStart = current.time;
        while (i < freqs.length && Math.abs(freqs[i].freq - freq_sync) <= 150) i++;
        const syncEnd = freqs[Math.min(i, freqs.length - 1)].time;

        syncSegments.push({ t0: syncStart, t1: syncEnd, type: 'sync' });

        writeRowPixels(pixels, cols, rowIdx, rowBufY, rowBufCr, rowBufCb, format, ycrcb2rgb);
        compIdx = 0;
        rowIdx++;
        if (rowIdx >= totalLines) break;

        compStartTime = syncEnd;
        continue;
      }

      // 3. 超时强制换行/换分量保护 (满数据量丢包自恢复机制)
      if (current.time - compStartTime >= compMs[compIdx]) {
        compStartTime += compMs[compIdx];
        compIdx++;
        if (compIdx >= compOrder.length) {
          writeRowPixels(pixels, cols, rowIdx, rowBufY, rowBufCr, rowBufCb, format, ycrcb2rgb);
          compIdx = 0;
          rowIdx++;
        }
        if (rowIdx >= totalLines) break;
      }

      // 4. 普通序列：根据当前时间偏移，计算像素索引并填入缓存
      const bufInfo = resolveCompBuffer(compOrder[compIdx], rowIdx);
      const elapsed = current.time - compStartTime;
      const px = Math.floor((elapsed / compMs[compIdx]) * cols);

      if (px >= 0 && px < cols) {
        const val = Math.max(0, Math.min(255, Math.round((current.freq - freq_black) / (freq_white - freq_black) * 255)));
        if (bufInfo.target === 'Y') rowBufY[px] = val;
        else if (bufInfo.target === 'Cr') rowBufCr[px] = val;
        else if (bufInfo.target === 'Cb') rowBufCb[px] = val;
      }
    }

    i++;
  }

  return { pixels, width: cols, height: totalLines, syncSegments, overlaySegments };
}

// ═══════════════════════════════════════════
// 3. 辅助功能 (保持原逻辑结构)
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