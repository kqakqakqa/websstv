/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * 第一层：freqs → patterns
 * （SSTV 时序识别层 / sequence interpreter）
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * 【整体职责】
 *
 *   输入：
 *     audioToFreqs() 产生的频率点数组：
 *
 *       freqs[] = {
 *         idx,      // 原始采样索引
 *         freq,     // Hz
 *         time      // ms
 *       }
 *
 *   输出：
 *
 *     {
 *       patterns: [
 *         {
 *           startIdx,
 *           endIdx,
 *           type,
 *           color?,
 *           bitIdx?,
 *           freq?,
 *           freqInfo?
 *         }
 *       ]
 *     }
 *
 *   本层不负责：
 *
 *     - 图像解码
 *     - RGB/YCrCb 转换
 *     - 像素生成
 *     - 行同步校正
 *
 *   本层只负责：
 *
 *     “把频率时间序列切分成 pattern 序列”
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【整体架构】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   本文件本质上是一个：
 *
 *     sequence interpreter（序列解释器）
 *
 *   sequence 来源只有两种：
 *
 *     1. sequence_leaderVis
 *        SSTV 信号头（leader + VIS）
 *
 *     2. mode.sequence
 *        某个 SSTV mode 的图像扫描序列
 *
 *   两者都由统一的：
 *
 *     execSequence()
 *
 *   执行。
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【执行阶段】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   阶段1：SEARCH
 *
 *     在整个 freqs 中滑动搜索：
 *
 *       sequence_leaderVis
 *
 *     直到找到合法 SSTV 信号头。
 *
 *     SEARCH 失败：
 *
 *       当前区域视为普通 color 区域，
 *       指针按 duration 向前推进。
 *
 *   阶段2：DECODE
 *
 *     从 leaderVis 结束位置开始，
 *     执行：
 *
 *       mode.sequence
 *
 *     将图像扫描过程切分为：
 *
 *       sync / color / match
 *
 *     等 pattern。
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【step 类型】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   sequence 中允许的 step：
 *
 *   ┌──────────┬──────────────────────────────────────────┐
 *   │ type     │ 含义                                     │
 *   ├──────────┼──────────────────────────────────────────┤
 *   │ match    │ 尝试匹配指定频率 pattern                 │
 *   │ sync     │ 同 match，但失败 fallback 不同           │
 *   │ color    │ 直接截取 duration 时间范围               │
 *   │ visBit   │ 匹配 VIS bit（1100Hz/1300Hz）            │
 *   │ loop     │ 循环执行子 sequence                      │
 *   └──────────┴──────────────────────────────────────────┘
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【match/sync 的区别】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   两者都会：
 *
 *     调用 matchPattern()
 *
 *   真正区别只在：
 *
 *     “匹配失败后的 fallback 策略”
 *
 *   ┌────────┬────────────────────────────────────────────┐
 *   │ type   │ fallback                                   │
 *   ├────────┼────────────────────────────────────────────┤
 *   │ sync   │ 整段 duration 视为 sync                    │
 *   │ match  │ 先写半段 color，再重试一次 match           │
 *   └────────┴────────────────────────────────────────────┘
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【match 的行为】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   match 成功：
 *
 *     matchPattern 找到目标频率：
 *
 *       → 写入 matchType
 *       → 指针跳到匹配末尾
 *
 *   match 失败：
 *
 *       → 写入半段 color
 *       → 前进 ½duration
 *       → 再匹配一次当前 match
 *
 *         成功：
 *           写入 matchType
 *
 *         失败：
 *           再写半段 color
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【sync 的行为】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   sync 成功：
 *
 *       → 写入匹配到的 sync
 *       → 指针跳到匹配末尾
 *
 *   sync 失败：
 *
 *       → 整段 duration 直接视为 sync
 *       → 指针前进整个 duration
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【VIS bit】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   visBit 会同时检测：
 *
 *     visBit_0 → 1300Hz
 *     visBit_1 → 1100Hz
 *
 *   若两者都匹配：
 *
 *     取 start 更靠前者。
 *
 *   输出：
 *
 *     visBit_0 / visBit_1
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【matchPattern 调用方式】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   matchPattern API：
 *
 *     matchPattern(
 *       freqsSlice,
 *       pattern,
 *       pointerIndex
 *     )
 *
 *   本文件不会直接在全局 freqs 上匹配，
 *   而是：
 *
 *     matchInWindow()
 *
 *   在局部时间窗口内切片调用：
 *
 *     [t0 - dur, t0 + 2×dur]
 *
 *   这样可以：
 *
 *     - 容忍微小时间偏移
 *     - 避免前后 pattern 轻微重叠导致漏检
 *     - 限制搜索范围
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【辅助函数】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   advanceByTime(idx, ms)
 *
 *     从当前 index 按时间推进。
 *
 *   emitPattern(obj)
 *
 *     写入 pattern。
 *
 *   matchInWindow(i0, pattern)
 *
 *     在局部时间窗口调用 matchPattern。
 *
 *   detectVisBit(idx, ctx)
 *
 *     匹配 VIS bit。
 *
 *   matchOrFallback(idx, step)
 *
 *     执行 match/sync。
 *
 *   execSequence(seq, startI, ctx)
 *
 *     sequence 解释器。
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【SEARCH 阶段】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   SEARCH 会不断尝试：
 *
 *     execSequence(sequence_leaderVis)
 *
 *   成功：
 *
 *     → 进入 DECODE
 *
 *   失败：
 *
 *     → 回滚失败过程中产生的 pattern
 *     → 当前区域视为普通 color
 *     → 向前推进
 *     → 继续搜索
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【DECODE 阶段】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   DECODE 直接执行：
 *
 *     execSequence(mode.sequence)
 *
 *   sequence 会持续消费 freqs，
 *   直到：
 *
 *     - sequence 结束
 *     - freqs 耗尽
 *     - loop 无法继续推进
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【后处理】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   相邻且：
 *
 *     type 相同
 *     color 相同
 *
 *   的 pattern 会被合并。
 *
 *   visBit 不参与合并。
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【关键频率】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   leaderTone      1900Hz / 300ms
 *   leaderBreak     1200Hz / 10ms
 *   visStart/Stop   1200Hz / 30ms
 *   visBit_0        1300Hz / 30ms
 *   visBit_1        1100Hz / 30ms
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 */
import { sequence_leaderVis, patterns as patternDefs } from './sstvModes.config.js';
import { matchPattern, freqThresholdK } from './matchPattern.js';

const MATCH_TOLERANCE = 10;
const SYNC_ALIGN_RANGE_MS = 30;      // 整体sync匹配左右调整距离上限
const SYNC_ALIGN_OFFSET_STEPS = 20;  // 偏移档数（21个候选）
const SYNC_ALIGN_SCALE_STEPS = 20;   // 缩放档数（21个候选，±0.005）
const SYNC_ALIGN_SCALE_RANGE = 0.005;

export function freqsToPatterns(freqs, mode) {
  const patterns = [];

  // =========================================================
  // 工具
  // =========================================================

  function emitPattern(obj) {
    patterns.push(obj);
  }

  function advanceByTime(idx, ms) {
    if (idx >= freqs.length) return freqs.length;

    const tEnd = freqs[idx].time + ms;

    let endIdx = idx;

    while (
      endIdx < freqs.length &&
      freqs[endIdx].time < tEnd
    ) {
      endIdx++;
    }

    if (endIdx <= idx) {
      endIdx = Math.min(idx + 1, freqs.length);
    }

    return endIdx;
  }

  // 统计 sequence 中一次 loop 迭代产生多少 newLine（递归处理嵌套 loop）
  function countNewLinesPerLoopIteration(seq) {
    let count = 0;
    for (const step of seq) {
      if (step.type === 'loop') {
        count += countNewLinesPerLoopIteration(step.sequence);
      } else if (step.type === 'color' && step.layout && step.layout.includes('newLine')) {
        count++;
      }
    }
    return count;
  }

  // =========================================================
  // 展平 sequence 为线性 step 列表（展开所有 loop）
  // 每个 step: { type, dur, relOff, relEnd, color?, pattern? }
  // maxLoops: 展开 loop 的最大次数，默认 999999
  // =========================================================

  function flattenSequence(seq, maxLoops) {
    const steps = [];
    function walk(subSeq) {
      for (const step of subSeq) {
        const dur = step.pattern?.duration || step.duration || 0;
        if (step.type === 'loop') {
          let loopMax = maxLoops;
          if (loopMax == null) loopMax = 999999;
          if (maxLoops == null && mode && mode.lines) {
            const npl = countNewLinesPerLoopIteration([step]);
            if (npl > 0) loopMax = Math.ceil(mode.lines / npl);
          }
          for (let i = 0; i < loopMax; i++) {
            walk(step.sequence);
          }
        } else {
          steps.push({
            type: step.type,
            dur,
            color: step.color,
            pattern: step.pattern || null,
            layout: step.layout || null,
          });
        }
      }
    }
    walk(seq);

    // 计算 relOff / relEnd
    let off = 0;
    for (const s of steps) {
      s.relOff = off;
      off += s.dur;
      s.relEnd = off;
    }

    return steps;
  }

  // =========================================================
  // 整体 sync 匹配：搜索最佳偏移 + 最佳缩放
  // 返回 { offsetMs, scale }
  // =========================================================

  function globalSyncAlign(freqs, decodeStartIdx, mode) {
    // 用完整展开的 flatSteps（和 DECODE 同一个），均匀选择 20 个 sync
    const allSteps = flattenSequence(mode.sequence);
    const allSyncs = allSteps.filter(s => s.type === 'sync');
    if (allSyncs.length === 0) return { offsetMs: 0, scale: 1, flatSteps: allSteps };

    // 均匀采样 20 个 sync
    const N = 20;
    const syncs = [];
    if (allSyncs.length <= N) {
      syncs.push(...allSyncs);
    } else {
      for (let i = 0; i < N; i++) {
        syncs.push(allSyncs[Math.floor(i * allSyncs.length / N)]);
      }
    }

    const t0 = freqs[decodeStartIdx].time;

    // 预计算 inRange 数组
    const inRangeCache = new Map();
    function getInRange(freq) {
      const key = freq.toFixed(0);
      if (inRangeCache.has(key)) return inRangeCache.get(key);
      const fLo = freq / freqThresholdK;
      const fHi = freq * freqThresholdK;
      const arr = new Uint8Array(freqs.length);
      for (let j = 0; j < freqs.length; j++) {
        arr[j] = (freqs[j].freq >= fLo && freqs[j].freq <= fHi) ? 1 : 0;
      }
      inRangeCache.set(key, arr);
      return arr;
    }

    // 总 sync 时长（全部迭代），用于时间加权归一化
    const totalSyncDur = syncs.reduce((sum, s) => sum + s.dur, 0);

    function score(offsetMs, scale) {
      let weightedSum = 0;
      for (const s of syncs) {
        const tStart = t0 + offsetMs + s.relOff * scale;
        const tEnd = tStart + s.dur * scale;
        const inRange = getInRange(s.pattern.freq);
        let si = decodeStartIdx;
        while (si > 0 && freqs[si - 1].time > tStart) si--;
        while (si < freqs.length && freqs[si].time < tStart) si++;
        if (si >= freqs.length) continue;
        let ei = si;
        while (ei < freqs.length && freqs[ei].time < tEnd) ei++;
        const cnt = ei - si;
        if (cnt <= 0) continue;
        let sum = 0;
        for (let k = si; k < ei; k++) sum += inRange[k];
        weightedSum += (sum / cnt) * (s.dur / totalSyncDur);
      }
      return weightedSum;
    }

    // 三次二分搜索：每次范围 = 上次最佳值 ± 上次步长的 2 倍，再分 20 档
    let bestOffset = 0, bestScale = 1, bestScore = -Infinity;
    let offsetRange = SYNC_ALIGN_RANGE_MS;
    let scaleRange = SYNC_ALIGN_SCALE_RANGE;

    for (let pass = 0; pass < 3; pass++) {
      const passOffsetStep = (offsetRange * 2) / SYNC_ALIGN_OFFSET_STEPS;
      const passScaleStep = (scaleRange * 2) / SYNC_ALIGN_SCALE_STEPS;

      // 本轮搜索中心（以上一轮 best 为准）
      const centerOffset = bestOffset;
      const centerScale = bestScale;
      let passBestOffset = centerOffset, passBestScale = centerScale, passBestScore = -Infinity;
      const passScores = [];

      for (let oi = 0; oi <= SYNC_ALIGN_OFFSET_STEPS; oi++) {
        const offset = centerOffset - offsetRange + oi * passOffsetStep;
        const row = [];
        for (let si = 0; si <= SYNC_ALIGN_SCALE_STEPS; si++) {
          const scale = centerScale - scaleRange + si * passScaleStep;
          const s = score(offset, scale);
          row.push(s);
          if (s > passBestScore) { passBestScore = s; passBestOffset = offset; passBestScale = scale; }
        }
        passScores.push(row);
      }

      // 更新全局 best
      if (passBestScore > bestScore) {
        bestScore = passBestScore;
        bestOffset = passBestOffset;
        bestScale = passBestScale;
      }

      // 打印评分矩阵（以 center 为参考）
      const offsetLabels = [];
      for (let oi = 0; oi <= SYNC_ALIGN_OFFSET_STEPS; oi++) offsetLabels.push(`${(centerOffset - offsetRange + oi * passOffsetStep).toFixed(1)}ms`);
      console.log(`[globalSyncAlign] pass${pass + 1} offset\\scale\t${offsetLabels.join('\t')}`);
      for (let si = 0; si <= SYNC_ALIGN_SCALE_STEPS; si++) {
        const sc = centerScale - scaleRange + si * passScaleStep;
        const row = [];
        for (let oi = 0; oi < passScores.length; oi++) row.push(passScores[oi][si].toFixed(6));
        console.log(`${sc.toFixed(6)}\t${row.join('\t')}`);
      }

      console.log(`[globalSyncAlign] pass${pass + 1} result: center=(${centerOffset.toFixed(1)}ms,${centerScale.toFixed(6)}) best=(${passBestOffset.toFixed(3)}ms,${passBestScale.toFixed(6)}) score=${passBestScore.toFixed(6)}`);

      // 下一轮范围 = 当前步长的 2 倍
      offsetRange = passOffsetStep * 2;
      scaleRange = passScaleStep * 2;
    }

    // ←── 最终结果：bestOffset / bestScale 即三次二分搜索后的全局最优 ──→
    console.log(`[globalSyncAlign] final offset=${bestOffset.toFixed(3)}ms scale=${bestScale.toFixed(6)} score=${bestScore.toFixed(6)} syncs:${syncs.length}`);
    return { offsetMs: bestOffset, scale: bestScale, flatSteps: allSteps };
  }

  // =========================================================
  // matchPattern window 包装
  // 不改 matchPattern API
  // =========================================================

  function matchInWindow(i0, pattern) {
    const dur = pattern?.duration || 100;

    const t0 = freqs[i0].time;

    const tWindowStart = Math.max(
      freqs[0].time,
      t0 - dur
    );

    const tWindowEnd = t0 + dur * 2;

    let wStart = i0;
    while (
      wStart > 0 &&
      freqs[wStart - 1].time >= tWindowStart
    ) {
      wStart--;
    }

    let wEnd = i0;
    while (
      wEnd < freqs.length &&
      freqs[wEnd].time < tWindowEnd
    ) {
      wEnd++;
    }

    if (wEnd <= wStart) return [];

    const slice = freqs.slice(wStart, wEnd);

    const pointer = i0 - wStart;

    const results = matchPattern(
      slice,
      pattern,
      pointer
    );

    return results
      .map(r => {
        // Math.max(i0, ...) 不是冗余代码。
        // matchPattern 在窗口内贪心搜索时可能向左漂移，找到的匹配起点
        // 可能早于当前指针 i0。若不 clamp，后续 pattern 的 startIdx
        // 会回退到上一个 pattern 的范围内，造成图块重叠。
        const startIdx = Math.max(
          i0,
          wStart + r.start
        );

        const endIdx = wStart + r.end;

        // matched（贪心前初始窗口）的相对索引 → 全局索引
        const matchedStartIdx = wStart + (r.matchedStart ?? r.start);
        const matchedEndIdx = wStart + (r.matchedEnd ?? r.end);

        if (startIdx >= endIdx) {
          return null;
        }

        return {
          startIdx,
          endIdx,
          matchedStartIdx,
          matchedEndIdx,
        };
      })
      .filter(Boolean);
  }

  // =========================================================
  // visBit
  // =========================================================

  function detectVisBit(idx, ctx) {
    const m0 = matchInWindow(idx, patternDefs.visBit_0);
    const m1 = matchInWindow(idx, patternDefs.visBit_1);

    const has0 =
      m0.length &&
      m0[0].startIdx - idx <= MATCH_TOLERANCE;

    const has1 =
      m1.length &&
      m1[0].startIdx - idx <= MATCH_TOLERANCE;

    if (!has0 && !has1) {
      return null;
    }

    let selected;
    let type;
    let freq;

    if (has0 && has1) {
      // 期望窗口：[tPointer, tPointer+duration]
      const dur = patternDefs.visBit_0.duration;
      const tExpectedStart = freqs[idx].time;
      const tExpectedEnd = tExpectedStart + dur;
      // 计算匹配窗口与期望窗口的重叠时间
      function overlap(tS, tE) {
        const oStart = Math.max(tS, tExpectedStart);
        const oEnd = Math.min(tE, tExpectedEnd);
        return Math.max(0, oEnd - oStart);
      }
      // 用 matched（贪心前初始窗口）比较
      const t0Start = freqs[m0[0].matchedStartIdx].time;
      const t0End = freqs[m0[0].matchedEndIdx].time;
      const t1Start = freqs[m1[0].matchedStartIdx].time;
      const t1End = freqs[m1[0].matchedEndIdx].time;
      const overlap0 = overlap(t0Start, t0End);
      const overlap1 = overlap(t1Start, t1End);
      // 优先选择 matched tRange 与 [tPointer, tPointer+duration] 重叠更大的匹配
      if (overlap0 >= overlap1) {
        selected = m0[0];
        type = 'visBit_0';
        freq = patternDefs.visBit_0.freq;
      } else {
        selected = m1[0];
        type = 'visBit_1';
        freq = patternDefs.visBit_1.freq;
      }
    } else if (has0) {
      selected = m0[0];
      type = 'visBit_0';
      freq = patternDefs.visBit_0.freq;
    } else {
      selected = m1[0];
      type = 'visBit_1';
      freq = patternDefs.visBit_1.freq;
    }

    emitPattern({
      startIdx: selected.startIdx,
      endIdx: selected.endIdx,
      type,
      bitIdx: ctx.visBitIdx++,
      freq,
    });

    return selected.endIdx;
  }

  // =========================================================
  // match/sync
  // sync：固定时长，不调用 matchPattern 做可变长度搜索
  // match（仅 leaderVis 使用）：仍然调用 matchPattern
  // =========================================================

  function matchOrFallback(idx, step) {
    const dur = step.pattern?.duration || 100;

    const matchType =
      step.label || step.type;

    const freqInfo = step.pattern
      ? {
        freq: step.pattern.freq,
        freqThreshold: step.pattern.freqThreshold,
      }
      : null;

    // =====================================================
    // sync：固定时长，直接按 duration 推进
    // =====================================================

    if (step.type === 'sync') {
      const endIdx = advanceByTime(idx, dur);

      emitPattern({
        startIdx: idx,
        endIdx,
        type: matchType,
        freqInfo,
      });

      return endIdx;
    }

    // =====================================================
    // match（仅 leaderVis 使用）
    // =====================================================

    const matches = matchInWindow(idx, step.pattern);

    const matched =
      matches.length &&
      matches[0].startIdx - idx <= MATCH_TOLERANCE;

    // 成功
    if (matched) {
      const m = matches[0];

      emitPattern({
        startIdx: m.startIdx,
        endIdx: m.endIdx,
        type: matchType,
        freqInfo,
      });

      return m.endIdx;
    }

    // match fallback
    const half = dur / 2;

    const halfEnd = advanceByTime(idx, half);

    emitPattern({
      startIdx: idx,
      endIdx: halfEnd,
      type: 'color',
      freqInfo,
    });

    const retry = matchInWindow(
      halfEnd,
      step.pattern
    );

    const retryMatched =
      retry.length &&
      retry[0].startIdx - halfEnd <= MATCH_TOLERANCE;

    if (retryMatched) {
      const m = retry[0];

      emitPattern({
        startIdx: m.startIdx,
        endIdx: m.endIdx,
        type: matchType,
        freqInfo,
      });

      return m.endIdx;
    }

    const halfEnd2 = advanceByTime(
      halfEnd,
      half
    );

    emitPattern({
      startIdx: halfEnd,
      endIdx: halfEnd2,
      type: 'color',
      freqInfo,
    });

    return halfEnd2;
  }

  // =========================================================
  // sequence 执行器（SEARCH 阶段使用）
  // =========================================================

  function execSequence(seq, startI, ctx) {
    let idx = startI;

    for (const step of seq) {
      if (idx >= freqs.length) {
        return [idx, false];
      }

      if (
        step.type === 'match' ||
        step.type === 'sync'
      ) {
        idx = matchOrFallback(idx, step);
        continue;
      }

      // =====================================================
      // visBit
      // =====================================================

      if (step.type === 'visBit') {
        const newI = detectVisBit(idx, ctx);

        if (newI == null) {
          return [idx, false];
        }

        idx = newI;

        continue;
      }

      // =====================================================
      // color
      // =====================================================

      if (step.type === 'color') {
        const endIdx = advanceByTime(
          idx,
          step.duration
        );

        emitPattern({
          startIdx: idx,
          endIdx,
          type: 'color',
          color: step.color,
        });

        idx = endIdx;

        continue;
      }

      // =====================================================
      // loop
      // =====================================================

      if (step.type === 'loop') {
        // 根据 mode.lines 自动计算循环次数上限
        // maxLoops = totalLines / newLinePerLoop（向上取整）
        let maxLoops = step.maxLoops;
        if (maxLoops == null && mode && mode.lines) {
          const npl = countNewLinesPerLoopIteration([step]);
          if (npl > 0) {
            maxLoops = Math.ceil(mode.lines / npl);
          }
        }
        if (maxLoops == null) maxLoops = 999999;

        let loopCount = 0;

        while (
          loopCount < maxLoops &&
          idx < freqs.length
        ) {
          const [newI, ok] = execSequence(
            step.sequence,
            idx,
            ctx
          );

          if (!ok || newI <= idx) {
            break;
          }

          idx = newI;

          loopCount++;
        }
      }
    }

    return [idx, true];
  }

  // =========================================================
  // 按展平 step 列表执行 DECODE（所有 step 已经展开，含 relOff/relEnd/dur）
  // 绝对时间定位，timeOffset 纯理论值，无累积误差
  // =========================================================

  function execFlatSteps(steps, startTime) {
    function findIndex(time) {
      let idx = 0;
      while (idx < freqs.length && freqs[idx].time < time) idx++;
      return idx;
    }

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const tStart = startTime + s.relOff;
      const tEnd = tStart + s.dur;
      const si = findIndex(tStart);
      if (si >= freqs.length) break;
      let ei = findIndex(tEnd);
      if (ei <= si) ei = Math.min(si + 1, freqs.length);

      const extraLabel = s.type === 'color' ? ` color:${s.color}` : s.type === 'sync' ? ` freq:${s.pattern?.freq}` : '';
      console.log(`[execFlat] step:${s.type}${extraLabel} dur:${s.dur.toFixed(1)} relStart:${s.relOff.toFixed(1)} relEnd:${s.relEnd.toFixed(1)} absStart:${tStart.toFixed(1)} absEnd:${tEnd.toFixed(1)} si:${si} ei:${ei} si.time:${freqs[si]?.time?.toFixed(1)} ei.time:${freqs[Math.min(ei, freqs.length - 1)]?.time?.toFixed(1)}`);

      const freqInfo = s.pattern
        ? { freq: s.pattern.freq, freqThreshold: s.pattern.freqThreshold }
        : null;

      if (s.type === 'sync') {
        emitPattern({ startIdx: si, endIdx: ei, type: 'sync', freqInfo });
      } else if (s.type === 'color') {
        emitPattern({ startIdx: si, endIdx: ei, type: 'color', color: s.color });
      }
    }
  }

  // =========================================================
  // SEARCH
  // =========================================================

  let i = 0;

  let decodeStart = -1;

  while (i < freqs.length) {
    const ctx = {
      visBitIdx: 0,
    };

    const beforePatternCount =
      patterns.length;

    const [newI, ok] = execSequence(
      sequence_leaderVis,
      i,
      ctx
    );

    if (ok) {
      decodeStart = newI;
      break;
    }

    // SEARCH失败：
    // 清除失败过程中产生的pattern
    patterns.length = beforePatternCount;

    // 写 SEARCH color fallback
    const fallbackEnd = advanceByTime(i, 100);

    emitPattern({
      startIdx: i,
      endIdx: fallbackEnd,
      type: 'color',
    });

    i = fallbackEnd;
  }

  // =========================================================
  // DECODE
  // leaderVis 只作为初步位置提供，得出 sstvMode 和 decodeStart 后
  // 用整体 sync 匹配找到最佳偏移，再执行 sequence
  // =========================================================

  if (
    decodeStart >= 0 &&
    mode?.sequence
  ) {
    // 整体 sync 匹配：找到最佳偏移和缩放，同时返回已展平的 flatSteps
    const { offsetMs, scale, flatSteps } = globalSyncAlign(freqs, decodeStart, mode);

    // 将 decodeStart 调整到最佳偏移位置
    if (offsetMs !== 0) {
      const targetTime = freqs[decodeStart].time + offsetMs;
      let newStart = decodeStart;
      if (offsetMs < 0) {
        while (newStart > 0 && freqs[newStart - 1].time > targetTime) newStart--;
      } else {
        while (newStart < freqs.length - 1 && freqs[newStart].time < targetTime) newStart++;
      }
      decodeStart = newStart;
    }

    // 对新展开的 flatSteps 做深拷贝，应用缩放到 relOff/relEnd/dur（避免污染评分用的原始数据）
    const decodeSteps = flatSteps.map(s => ({ ...s }));
    if (scale !== 1) {
      for (const s of decodeSteps) {
        s.relOff *= scale;
        s.relEnd *= scale;
        s.dur *= scale;
      }
    }
    console.log(`[DECODE] steps:${decodeSteps.length} totalDur:${decodeSteps.length > 0 ? decodeSteps[decodeSteps.length - 1].relEnd.toFixed(0) : 0} scale:${scale.toFixed(6)}`);

    execFlatSteps(
      decodeSteps,
      freqs[decodeStart].time,
    );
  }

  // =========================================================
  // merge
  // =========================================================

  const merged = [];

  for (const s of patterns) {
    const isVisBit =
      s.type === 'visBit_0' ||
      s.type === 'visBit_1';

    const last =
      merged[merged.length - 1];

    if (
      !isVisBit &&
      last &&
      last.type === s.type &&
      last.color === s.color
    ) {
      last.endIdx = s.endIdx;
    } else {
      merged.push({
        startIdx: s.startIdx,
        endIdx: s.endIdx,
        type: s.type,
        color: s.color,
        bitIdx: s.bitIdx,
        freq: s.freq,
        freqInfo: s.freqInfo,
      });
    }
  }

  return {
    patterns: merged,
  };
}