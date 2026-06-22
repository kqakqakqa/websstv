/**
 * SSTV 解码引擎 — 两层状态机
 *   第一层：freqs → patterns（纯序列识别）
 *   第二层：patterns → pixels（解码生成图片）
 * 导出: decodeSSTV
 */
import { visMap, patterns as patternDefs } from './sstvModes.config.js';
import { audioToFreqs } from './audioToFreqs.js';
import { freqsToPatterns } from './freqsToPatterns.js';
import { patternsToPixels } from './patternsToPixels.js';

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
    const visCode2 = extractVisCodeFromPatterns(p2, freqs);
    const result = patternsToPixels(freqs, p2, activeMode);
    return buildResult(freqs, result, activeMode, p2, visCode2);
  }

  // ── 第二层：patterns → pixels ──
  const result = patternsToPixels(freqs, patterns, activeMode);
  return buildResult(freqs, result, activeMode, patterns, visCode);
}

// 从 patterns 提取 VIS code（8 位，8 个电平按时间顺序 MSB-first 直接拼成数值）
// config 中 mode.vis 与此格式一致
function extractVisCodeFromPatterns(patterns, freqs) {
  const visBits = patterns.filter(p => p.type === 'visBit_0' || p.type === 'visBit_1').sort((a, b) => (a.bitIdx ?? 0) - (b.bitIdx ?? 0));
  if (visBits.length < 7) return null;
  const bits = visBits.map(p => p.type === 'visBit_0' ? 0 : 1);
  let result = 0;
  for (let i = 0; i < bits.length && i < 8; i++) {
    result |= bits[i] << (7 - i);
  }
  return result;
}

function buildResult(freqs, result, activeMode, patterns, visCode) {
  const visOverlay = buildVisOverlayFromPatterns(patterns, freqs);

  return {
    pixels: result.pixels,
    width: activeMode.cols,
    height: activeMode.lines,
    visOverlay,
    annotation: patterns,
    _freqs: freqs,
    autoDetectedMode: activeMode,
    visCode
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