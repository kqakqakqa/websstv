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
 *   advanceByTime(ci, ms)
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
 *   detectVisBit(ci, ctx)
 *
 *     匹配 VIS bit。
 *
 *   matchOrFallback(ci, step)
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
import { matchPattern } from './matchPattern.js';

const MATCH_TOLERANCE = 10;

export function freqsToPatterns(freqs, mode) {
  const patterns = [];

  // =========================================================
  // 工具
  // =========================================================

  function emitPattern(obj) {
    patterns.push(obj);
  }

  function advanceByTime(ci, ms) {
    if (ci >= freqs.length) return freqs.length;

    const tEnd = freqs[ci].time + ms;

    let endIdx = ci;

    while (
      endIdx < freqs.length &&
      freqs[endIdx].time < tEnd
    ) {
      endIdx++;
    }

    if (endIdx <= ci) {
      endIdx = Math.min(ci + 1, freqs.length);
    }

    return endIdx;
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

        if (startIdx >= endIdx) {
          return null;
        }

        return {
          startIdx,
          endIdx,
        };
      })
      .filter(Boolean);
  }

  // =========================================================
  // visBit
  // =========================================================

  function detectVisBit(ci, ctx) {
    const m0 = matchInWindow(ci, patternDefs.visBit_0);
    const m1 = matchInWindow(ci, patternDefs.visBit_1);

    const has0 =
      m0.length &&
      m0[0].startIdx - ci <= MATCH_TOLERANCE;

    const has1 =
      m1.length &&
      m1[0].startIdx - ci <= MATCH_TOLERANCE;

    if (!has0 && !has1) {
      return null;
    }

    let selected;
    let type;
    let freq;

    if (has0 && has1) {
      if (m0[0].startIdx <= m1[0].startIdx) {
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
  // =========================================================

  function matchOrFallback(ci, step) {
    const dur = step.pattern?.duration || 100;

    const matches = matchInWindow(ci, step.pattern);

    const matched =
      matches.length &&
      matches[0].startIdx - ci <= MATCH_TOLERANCE;

    const matchType =
      step.label || step.type;

    const freqInfo = step.pattern
      ? {
        freq: step.pattern.freq,
        freqThreshold: step.pattern.freqThreshold,
      }
      : null;

    // =====================================================
    // 成功
    // =====================================================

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

    // =====================================================
    // sync fallback
    // =====================================================

    if (step.type === 'sync') {
      const endIdx = advanceByTime(ci, dur);

      emitPattern({
        startIdx: ci,
        endIdx,
        type: matchType,
        freqInfo,
      });

      return endIdx;
    }

    // =====================================================
    // match fallback
    // =====================================================

    const half = dur / 2;

    const halfEnd = advanceByTime(ci, half);

    emitPattern({
      startIdx: ci,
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
  // sequence 执行器
  // =========================================================

  function execSequence(seq, startI, ctx) {
    let ci = startI;

    for (const step of seq) {
      if (ci >= freqs.length) {
        return [ci, false];
      }

      if (
        step.type === 'match' ||
        step.type === 'sync'
      ) {
        ci = matchOrFallback(ci, step);
        continue;
      }

      // =====================================================
      // visBit
      // =====================================================

      if (step.type === 'visBit') {
        const newI = detectVisBit(ci, ctx);

        if (newI == null) {
          return [ci, false];
        }

        ci = newI;

        continue;
      }

      // =====================================================
      // color
      // =====================================================

      if (step.type === 'color') {
        const endIdx = advanceByTime(
          ci,
          step.duration
        );

        emitPattern({
          startIdx: ci,
          endIdx,
          type: 'color',
          color: step.color,
        });

        ci = endIdx;

        continue;
      }

      // =====================================================
      // loop
      // =====================================================

      if (step.type === 'loop') {
        const maxLoops =
          step.maxLoops || 999999;

        let loopCount = 0;

        while (
          loopCount < maxLoops &&
          ci < freqs.length
        ) {
          const [newI, ok] = execSequence(
            step.sequence,
            ci,
            ctx
          );

          if (!ok || newI <= ci) {
            break;
          }

          ci = newI;

          loopCount++;
        }
      }
    }

    return [ci, true];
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
  // =========================================================

  if (
    decodeStart >= 0 &&
    mode?.sequence
  ) {
    execSequence(
      mode.sequence,
      decodeStart,
      {
        visBitIdx: 7,
      }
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