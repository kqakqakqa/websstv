/**
 * 第一层：freqs → patterns（纯序列识别）
 */
import { patternMatchRules, freq_visBit_0, freq_visBit_1, duration_leaderTone, duration_leaderBreak, duration_visBit } from './sstvModes.config.js';
import { matchPattern } from './matchPattern.js';

const CAL_HEADER_MS = duration_leaderTone * 2 + duration_leaderBreak;
const VIS_MS = duration_visBit * 10;
const MAX_KNOWN_SEQ_MS = Math.max(CAL_HEADER_MS, VIS_MS);
const WINDOW_MS = MAX_KNOWN_SEQ_MS * 2;

export function freqsToPatterns(freqs, syncRule) {
  const patterns = [];
  const leaderTonePatterns = [];
  const visBitPatterns = [];

  // SEARCH 子状态
  const SEARCH_L1 = 0;
  const SEARCH_BREAK = 1;
  const SEARCH_L2 = 2;

  let state = 'SEARCH';
  let searchSub = SEARCH_L1;
  let i = 0;
  let visStartT = 0;
  let visBitIdx = 0;

  // ══════════════════════════════════════════════════════
  // !! 守护：禁止指针增加过慢。增加过慢说明状态机有 bug，必须立即停止。严禁删除此段代码
  // ══════════════════════════════════════════════════════
  let prevI = NaN;
  function guardNoBackward(newI) {
    if (newI < prevI + MAX_KNOWN_SEQ_MS) {
      console.error(`❌ 状态机指针增加过慢! i: ${prevI} → ${newI}, state: ${state}, searchSub: ${searchSub}`);
      return true;
    }
    prevI = newI;
    return false;
  }

  // 在 WINDOW_MS 时间窗口内找最靠前的匹配；找不到则标记前半窗口为 color 并跳到中间
  function forwardToMatch(i0, matchRule) {
    const t0 = freqs[i0].time;
    const tWindow = t0 + WINDOW_MS;
    let wEnd = i0;
    while (wEnd < freqs.length && freqs[wEnd].time < tWindow) wEnd++;
    const slice = freqs.slice(i0, wEnd);
    const matches = matchPattern(slice, matchRule);
    if (matches.length > 0) {
      return i0 + matches[0].start;
    }
    const tMid = t0 + WINDOW_MS / 2;
    let midIdx = i0;
    while (midIdx < freqs.length && freqs[midIdx].time < tMid) midIdx++;
    if (midIdx > i0) {
      patterns.push({ startIdx: i0, endIdx: midIdx - 1, type: 'color' });
    }
    return Math.max(midIdx, i0 + 1);
  }

  while (i < freqs.length) {
    if (guardNoBackward(i)) break;
    const current = freqs[i];

    // ── SEARCH：逐个匹配 leaderTone → break → leaderTone ──
    if (state === 'SEARCH') {
      if (searchSub === SEARCH_L1) {
        const matches = matchPattern(freqs.slice(i), patternMatchRules.leaderTone);
        if (matches.length > 0 && matches[0].start === 0) {
          const m = matches[0];
          const absStart = i + m.start;
          const absEnd = i + m.end;
          patterns.push({ startIdx: absStart, endIdx: absEnd, type: 'leaderTone', phase: 'first' });
          leaderTonePatterns.push({ t0: freqs[absStart].time, t1: freqs[absEnd - 1].time, type: 'leaderTone' });
          i = absEnd;
          searchSub = SEARCH_BREAK;
          continue;
        }
        if (matches.length > 0 && matches[0].start >= 2) {
          i += matches[0].start;
        } else {
          i = forwardToMatch(i, patternMatchRules.leaderTone);
        }
        continue;
      } else if (searchSub === SEARCH_BREAK) {
        const matches = matchPattern(freqs.slice(i), patternMatchRules.leaderBreak);
        if (matches.length > 0 && matches[0].start === 0) {
          const m = matches[0];
          const absStart = i + m.start;
          const absEnd = i + m.end;
          patterns.push({ startIdx: absStart, endIdx: absEnd, type: 'break' });
          i = absEnd;
          searchSub = SEARCH_L2;
          continue;
        }
        if (matches.length > 0 && matches[0].start >= 2) {
          i += matches[0].start;
        } else {
          i = forwardToMatch(i, patternMatchRules.leaderBreak);
          searchSub = SEARCH_L1;
        }
        continue;
      } else if (searchSub === SEARCH_L2) {
        const matches = matchPattern(freqs.slice(i), patternMatchRules.leaderTone);
        if (matches.length > 0 && matches[0].start === 0) {
          const m = matches[0];
          const absStart = i + m.start;
          const absEnd = i + m.end;
          patterns.push({ startIdx: absStart, endIdx: absEnd, type: 'leaderTone', phase: 'second' });
          leaderTonePatterns.push({ t0: freqs[absStart].time, t1: freqs[absEnd - 1].time, type: 'leaderTone' });
          visStartT = freqs[absEnd - 1].time;
          visBitPatterns.length = 0;
          visBitIdx = 0;
          i = absEnd;
          state = 'VIS_START';
          continue;
        }
        if (matches.length > 0 && matches[0].start >= 2) {
          i += matches[0].start;
        } else {
          i = forwardToMatch(i, patternMatchRules.leaderTone);
          searchSub = SEARCH_L1;
        }
        continue;
      }
    }

    // ── VIS_START：30ms 1200Hz ──
    if (state === 'VIS_START') {
      if (current.time - visStartT > 40) {
        state = 'SEARCH';
        continue;
      }
      const matches = matchPattern(freqs.slice(i), patternMatchRules.visStart);
      if (matches.length === 0) {
        i++;
        continue;
      }
      const m = matches[0];
      const absEnd = i + m.end;
      if (freqs[absEnd - 1].time - visStartT > 40) {
        state = 'SEARCH';
        continue;
      }
      patterns.push({ startIdx: i + m.start, endIdx: absEnd, type: 'visStart' });
      i = absEnd;
      state = 'VIS_BIT_0';
      continue;
    }

    // ── VIS_BIT_0 ~ VIS_BIT_7 ──
    if (state.startsWith('VIS_BIT_')) {
      const bitN = parseInt(state.split('_')[2]);
      const bitStart = visStartT + 30 + bitN * 30;
      const bitEnd = bitStart + 30;
      if (current.time >= bitEnd) {
        state = bitN >= 7 ? 'VIS_STOP' : 'VIS_BIT_' + (bitN + 1);
        visBitIdx = bitN + 1;
        continue;
      }
      const bitFreq = Math.round(current.freq);
      const isBit0 = Math.abs(bitFreq - freq_visBit_0) < Math.abs(bitFreq - freq_visBit_1);
      const visBitType = isBit0 ? 'visBit_0' : 'visBit_1';
      if (visBitPatterns.length <= bitN) {
        visBitPatterns.push({ t0: current.time, t1: current.time, type: visBitType, freq: bitFreq, bitIdx: bitN });
      } else {
        visBitPatterns[bitN].t1 = current.time;
      }
      patterns.push({ startIdx: i, endIdx: i + 1, type: visBitType, bitIdx: bitN, freq: bitFreq });
      i++;
      continue;
    }

    // ── VIS_STOP：30ms 1200Hz ──
    if (state === 'VIS_STOP') {
      if (current.time >= visStartT + VIS_MS) {
        state = 'DECODE_LINES';
        continue;
      }
      const matches = matchPattern(freqs.slice(i), patternMatchRules.visStop);
      if (matches.length === 0) {
        i++;
        continue;
      }
      const m = matches[0];
      const absEnd = i + m.end;
      if (freqs[absEnd - 1].time - visStartT > VIS_MS) {
        state = 'DECODE_LINES';
        continue;
      }
      patterns.push({ startIdx: i + m.start, endIdx: absEnd, type: 'visStop' });
      i = absEnd;
      state = 'DECODE_LINES';
      continue;
    }

    // ── DECODE_LINES：sync pulse 和 color ──
    if (state === 'DECODE_LINES') {
      const matches = matchPattern(freqs.slice(i), syncRule);
      if (matches.length > 0 && matches[0].start === 0) {
        const absEnd = i + matches[0].end;
        patterns.push({ startIdx: i + matches[0].start, endIdx: absEnd, type: 'sync' });
        i = absEnd;
        continue;
      }
      if (matches.length > 0 && matches[0].start >= 2) {
        const skipTo = i + matches[0].start;
        patterns.push({ startIdx: i, endIdx: skipTo - 1, type: 'color' });
        i = skipTo;
      } else {
        i = forwardToMatch(i, syncRule);
      }
      continue;
    }
  }

  // 合并同类型连续 pattern
  const merged = [];
  for (let si = 0; si < patterns.length; si++) {
    const s = patterns[si];
    let seqName = s.type;
    if (s.phase) seqName += ':' + s.phase;
    if (s.bitIdx !== undefined) seqName += ':bit' + s.bitIdx;
    const last = merged[merged.length - 1];
    if (last && last.type === seqName) {
      last.endIdx = s.endIdx;
    } else {
      merged.push({ startIdx: s.startIdx, endIdx: s.endIdx, type: seqName, phase: s.phase, bitIdx: s.bitIdx, freq: s.freq });
    }
  }
  // 修正 visBitPatterns 的时间范围
  for (let b = 0; b < visBitPatterns.length; b++) {
    const bitStart = visStartT + 30 + b * 30;
    const bitEnd = bitStart + 30;
    if (visBitPatterns[b].t1 <= visBitPatterns[b].t0) {
      visBitPatterns[b].t1 = bitEnd;
    }
    visBitPatterns[b].t0 = Math.min(visBitPatterns[b].t0, bitStart);
    visBitPatterns[b].t1 = Math.max(visBitPatterns[b].t1, bitStart + 5);
  }

  return { patterns: merged, leaderTonePatterns, visBitPatterns };
}
