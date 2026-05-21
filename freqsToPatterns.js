/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * 第一层：freqs → patterns（纯序列识别 —— 两层状态机架构的第一层）
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * 【整体思路】
 *   输入：audioToFreqs() 产出的频率点数组 `freqs[]`，每个元素 {idx, freq, time}
 *         time 单位为毫秒，freq 单位为 Hz
 *   输出：{ patterns: [{startIdx, endIdx, type, color?, ...}] }
 *
 *   两个阶段：
 *     SEARCH —— 搜索 SSTV 信号头（leader tone + VIS 码）
 *     DECODE —— 按 mode.sequence 逐段解析图像数据
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【核心规则 —— 排列组合表】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   seq 来源只有两种：leaderVis 表 或 pattern 表（mode.sequence）
 *   step 类型有三种：color、sync、match（另加 leaderVis 特有的 visBit）
 *
 *   ┌──────┬──────┬───────┬────────────────────────────────────────────┐
 *   │ seq  │ 匹配 │ step  │ 处理                                       │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │leader│ 成功 │ match │ 写 leaderTone/Break/visStart/visStop       │
 *   │Vis   │      │       │ 指针前进到匹配末尾，stateStep++             │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │leader│ 失败 │ match │ stateStep===0: 写 color(dur)，指针前进dur  │
 *   │Vis   │      │       │ stateStep>0:  回退 stateStep=0,i++         │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │leader│ 成功 │visBit │ 写 visBit_0/visBit_1，指针前进，step++     │
 *   │Vis   │      │       │ visBitCount++                              │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │leader│ 失败 │visBit │ 回退 stateStep=0，visBitCount=0，i++        │
 *   │Vis   │      │       │                                            │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │pattrn│ 成功 │ color │ 写 color(duration)，指针前进，下一个 step   │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │pattrn│ 失败 │ color │ (不可能——color 不匹配，直接截取)            │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │pattrn│ 成功 │ sync  │ matchPattern 在当前指针位置找到了目标频率      │
 *   │      │      │       │ → 写入 type='sync'，起止为匹配到的              │
 *   │      │      │       │   实际采样点范围                                 │
 *   │      │      │       │ → 指针跳到匹配末尾                               │
 *   │      │      │       │ → 取 config 序列中下一个 pattern 继续匹配         │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │pattrn│ 失败 │ sync  │ matchPattern 在当前指针位置没找到目标频率      │
 *   │      │      │       │ → 写入 type='sync'，起止为从当前                │
 *   │      │      │       │   指针往后的整个 duration 时间宽度对应的采样点     │
 *   │      │      │       │ → 指针前进整个 duration                          │
 *   │      │      │       │ → 取 config 序列中下一个 pattern 继续匹配         │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │pattrn│ 成功 │ match │ 同 sync 成功，匹配到则写 matchType              │
 *   ├──────┼──────┼───────┼────────────────────────────────────────────┤
 *   │pattrn│ 失败 │ match │ matchPattern 没找到 → 写 type='color'(半dur)  │
 *   │      │      │       │ → 指针前进 ½duration                         │
 *   │      │      │       │ → 再匹配一次当前match；成功则写matchType       │
 *   │      │      │       │ → 仍失败则写 color(半dur)，指针前进½duration   │
 *   │      │      │       │ → 取下一个 pattern 继续匹配                   │
 *   └──────┴──────┴───────┴────────────────────────────────────────────┘
 *
 *   不论匹配成功还是失败，都写 pattern 并进入下一个 step。
 *   除非 freqs 全部消费完，否则状态机不会停止。
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【使用的参数与常量】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   从 sstvModes.config.js 引入：
 *     sequence_leaderVis — 信号头固定序列
 *     patternDefs         — pattern 模板，含 freq/duration
 *
 *   从 matchPattern.js 引入：
 *     matchPattern(freqs, pattern, pointerIndex) → [{start, end}]
 *
 *   关键频率：
 *     leaderTone: 1900Hz/300ms    导频音
 *     leaderBreak: 1200Hz/10ms    导频中断
 *     visStart/visStop: 1200Hz/30ms  VIS 起止标记
 *     visBit_0: 1300Hz/30ms       VIS 数据位 0
 *     visBit_1: 1100Hz/30ms       VIS 数据位 1
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【辅助函数】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   matchInWindow(i0, rule): 在 [t0-dur, t0+2*dur] 窗口内调用 matchPattern
 *   matchOrFallback(ci, step): match/sync 的统一处理——成功写 pattern 并返回匹配末尾，
 *                              失败写 pattern(半dur) 并返回半dur末尾
 *   execSequence(seq, startI, ctx): 执行一个 sequence 数组，返回 [newI, ok]
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【阶段1: SEARCH】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   逐 step 匹配 sequence_leaderVis，stateStep 指向当前 step。
 *   序列完成（stateStep 走完且 visBitCount>=7）→ 切换到 DECODE。
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【阶段2: DECODE】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   逐顶层 step 执行 mode.sequence。ci 为当前指针。
 *   match/sync/color 都写 pattern 并进入下一个 step（参考排列组合表）。
 *   loop step：循环执行子序列，直到数据耗尽或 maxLoops。
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * 【后处理】
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *   合并同类型连续 pattern（相邻且 type+color 相同 → 合并 endIdx）
 *   visBit 不参与合并
 *
 *   { patterns: [{startIdx, endIdx, type, color?, bitIdx?, freq?}, ...] }
 */
import { sequence_leaderVis, patterns as patternDefs } from './sstvModes.config.js';
import { matchPattern } from './matchPattern.js';

const MAX_SEQ_MS = 1200;

export function freqsToPatterns(freqs, mode) {
  const patterns = [];

  let i = 0;

  // 在视野窗口内调用 matchPattern，窗口包含前面 1×duration + 后面 2×duration
  // 返回结果中的索引已转为相对 i0 的偏移（兼容旧调用方）
  function matchInWindow(i0, matchRule) {
    const dur = matchRule?.duration || 100;
    const t0 = freqs[i0].time;
    // 窗口起始：向前扩展 1×duration，防止因前一次匹配偏后而丢失后续 pattern 的前部
    const tWindowStart = Math.max(freqs[0].time, t0 - dur);
    let wStart = i0;
    while (wStart > 0 && freqs[wStart - 1].time >= tWindowStart) wStart--;
    // 窗口结束：向后扩展 2×duration
    const tWindowEnd = t0 + dur * 2;
    let wEnd = i0;
    while (wEnd < freqs.length && freqs[wEnd].time < tWindowEnd) wEnd++;
    if (wEnd <= wStart) return [];
    // pointerIndexInSlice: i0 在切片中的位置，matchPattern 从这里开始搜索 initial
    const pointerIndexInSlice = i0 - wStart;
    const results = matchPattern(freqs.slice(wStart, wEnd), matchRule, pointerIndexInSlice);
    // 将结果索引从相对切片起点转为相对 i0，并裁剪掉 i0 之前的部分（与上一个 pattern 重合的区域）
    return results.map(r => {
      const startRel = r.start - pointerIndexInSlice; // 可能为负（匹配到了 i0 之前）
      const endRel = r.end - pointerIndexInSlice;
      // 裁剪：舍弃上一个 pattern 结束之前的数据
      const clippedStart = Math.max(0, startRel);
      if (clippedStart >= endRel) return null; // 裁剪后为空
      return { start: clippedStart, end: endRel };
    }).filter(Boolean);
  }

  // ══════════════════════════════════════════════════════
  // match/sync step 的统一处理
  // sync：成功写 sync（匹配到的实际长度），失败写 sync（整个dur）
  // match：成功写 matchType（匹配到的实际长度），失败写 color（半dur）
  //        然后重试一次当前match；重试成功写 matchType，重试失败写 color（半dur）
  // ══════════════════════════════════════════════════════
  function matchOrFallback(ci, step) {
    const dur = step.pattern?.duration || 100;
    const halfDurMs = dur / 2;

    if (ci >= freqs.length) return ci;

    const matches = matchInWindow(ci, step.pattern);
    const matched = matches.length > 0 && matches[0].start <= 10;
    const matchType = step._label || 'sync';
    const freqInfo = step.pattern ? { freq: step.pattern.freq, freqThreshold: step.pattern.freqThreshold } : null;

    if (matched) {
      const m = matches[0];
      const absStart = ci + m.start;
      const absEnd = ci + m.end;
      patterns.push({ startIdx: absStart, endIdx: absEnd, type: matchType, freqInfo });
      return absEnd;
    } else {
      // 匹配失败
      const t0 = freqs[ci]?.time || 0;
      if (step.type === 'sync') {
        // sync 失败 → 写整个 duration 的 sync
        const tFullEnd = t0 + dur;
        let fullEndIdx = ci;
        while (fullEndIdx < freqs.length && freqs[fullEndIdx].time < tFullEnd) fullEndIdx++;
        if (fullEndIdx <= ci) fullEndIdx = Math.min(ci + 1, freqs.length);
        patterns.push({ startIdx: ci, endIdx: fullEndIdx, type: matchType, freqInfo });
        return fullEndIdx;
      } else {
        // match 失败 → 写半dur color，前进半dur，再匹配一次
        const tHalfEnd = t0 + halfDurMs;
        let halfEndIdx = ci;
        while (halfEndIdx < freqs.length && freqs[halfEndIdx].time < tHalfEnd) halfEndIdx++;
        if (halfEndIdx <= ci) halfEndIdx = Math.min(ci + 1, freqs.length);
        patterns.push({ startIdx: ci, endIdx: halfEndIdx, type: 'color', freqInfo });

        // 重试：在半dur末尾再匹配一次当前 match
        const retryCi = halfEndIdx;
        if (retryCi >= freqs.length) return retryCi;
        const retryMatches = matchInWindow(retryCi, step.pattern);
        const retryMatched = retryMatches.length > 0 && retryMatches[0].start <= 10;
        if (retryMatched) {
          const m = retryMatches[0];
          const absStart = retryCi + m.start;
          const absEnd = retryCi + m.end;
          patterns.push({ startIdx: absStart, endIdx: absEnd, type: matchType, freqInfo });
          return absEnd;
        } else {
          // 重试也失败 → 再写半dur color
          const t1 = freqs[retryCi]?.time || 0;
          const tHalfEnd2 = t1 + halfDurMs;
          let halfEndIdx2 = retryCi;
          while (halfEndIdx2 < freqs.length && freqs[halfEndIdx2].time < tHalfEnd2) halfEndIdx2++;
          if (halfEndIdx2 <= retryCi) halfEndIdx2 = Math.min(retryCi + 1, freqs.length);
          patterns.push({ startIdx: retryCi, endIdx: halfEndIdx2, type: 'color', freqInfo });
          return halfEndIdx2;
        }
      }
    }
  }

  // ══════════════════════════════════════════════════════
  // 通用：执行一个 sequence 数组
  // 返回 [newI, ok]，ok=false 表示数据耗尽
  // ══════════════════════════════════════════════════════
  function execSequence(seq, startI, ctx) {
    let ci = startI;
    for (let si = 0; si < seq.length; si++) {
      const step = seq[si];

      if (step.type === 'match' || step.type === 'sync') {
        if (ci >= freqs.length) {
          console.log(`    execSeq break: ci>=freqs.length at si=${si}/${seq.length}`);
          return [ci, false];
        }
        ci = matchOrFallback(ci, step);
      } else if (step.type === 'visBit') {
        const bitN = ctx.visBitIdx;
        console.log(`visBit[${bitN}] 开始匹配 ci=${ci} time=${freqs[ci]?.time?.toFixed(1)}`);
        const m0 = matchInWindow(ci, patternDefs.visBit_0);
        const m1 = matchInWindow(ci, patternDefs.visBit_1);
        const has0 = m0.length > 0 && m0[0].start <= 10;
        const has1 = m1.length > 0 && m1[0].start <= 10;
        if (!has0 && !has1) return [ci, false];
        let visBitType, absStart, absEnd, bitFreq;
        if (has0 && has1) {
          if (m0[0].start <= m1[0].start) {
            visBitType = 'visBit_0'; absStart = ci + m0[0].start; absEnd = ci + m0[0].end; bitFreq = patternDefs.visBit_0.freq;
          } else {
            visBitType = 'visBit_1'; absStart = ci + m1[0].start; absEnd = ci + m1[0].end; bitFreq = patternDefs.visBit_1.freq;
          }
        } else if (has0) {
          visBitType = 'visBit_0'; absStart = ci + m0[0].start; absEnd = ci + m0[0].end; bitFreq = patternDefs.visBit_0.freq;
        } else {
          visBitType = 'visBit_1'; absStart = ci + m1[0].start; absEnd = ci + m1[0].end; bitFreq = patternDefs.visBit_1.freq;
        }
        patterns.push({ startIdx: absStart, endIdx: absEnd, type: visBitType, bitIdx: bitN, freq: bitFreq });
        ctx.visBitIdx++;
        ci = absEnd;
      } else if (step.type === 'color') {
        const dur = step.duration;
        const cStart = freqs[ci]?.time || 0;
        const cEnd = cStart + dur;
        let cEndIdx = ci;
        while (cEndIdx < freqs.length && freqs[cEndIdx].time < cEnd) cEndIdx++;
        if (cEndIdx <= ci) {
          if (ci < freqs.length) {
            patterns.push({ startIdx: ci, endIdx: freqs.length, type: 'color', color: step.color });
            ci = freqs.length;
          }
          continue;
        }
        patterns.push({ startIdx: ci, endIdx: cEndIdx, type: 'color', color: step.color });
        ci = cEndIdx;
      } else if (step.type === 'loop') {
        const maxLoops = step.maxLoops || 9999;
        let loopCount = 0;
        while (loopCount < maxLoops && ci < freqs.length) {
          const [newI, ok] = execSequence(step.sequence, ci, ctx);
          if (!ok || newI <= ci) break;
          ci = newI;
          loopCount++;
        }
      }
    }
    return [ci, true];
  }

  // ══════════════════════════════════════════════════════
  // 阶段1: SEARCH — 状态机逐 step 匹配 sequence_leaderVis
  // ══════════════════════════════════════════════════════
  let state = 'SEARCH';
  let stateStep = 0;        // 当前在 sequence_leaderVis 中的位置
  let visStartT = 0;
  let visBitIdx = 0;
  let visBitCount = 0;      // 已匹配的 visBit 数量

  while (i < freqs.length && state === 'SEARCH') {
    if (i >= freqs.length) break;

    const step = sequence_leaderVis[stateStep];
    if (!step) {
      console.log(`⛔ SEARCH break: stateStep=${stateStep} >= seqLen=${sequence_leaderVis.length}, i=${i}/${freqs.length}`);
      break;
    }

    if (step.type === 'match') {
      const matches = matchInWindow(i, step.pattern);
      if (matches.length === 0 || matches[0].start > 10) {
        // 匹配失败：如果 stateStep===0，当前段当 color 步进半个视野；否则回退重搜
        if (stateStep === 0) {
          // leaderTone 还没找到，当前段标记为 color，步进 1×duration
          // 第一个状态机(SEARCH)输出的 color 不带颜色分量信息（无 color 字段）
          const dur = step.pattern?.duration || 100;
          const t0 = freqs[i].time;
          const tSafe = t0 + dur;
          let safeIdx = i;
          while (safeIdx < freqs.length && freqs[safeIdx].time < tSafe) safeIdx++;
          if (safeIdx <= i) safeIdx = i + 1;
          patterns.push({ startIdx: i, endIdx: safeIdx, type: 'color' });
          i = safeIdx;
        } else {
          // 已匹配部分 step，匹配中断 → 回退到 leaderTone 之后继续搜索
          stateStep = 0;
          visBitCount = 0;
          i++; // 步进 1 避免死循环
        }
        continue;
      }

      // 匹配成功
      const m = matches[0];
      const absStart = i + m.start;
      const absEnd = i + m.end;
      let pType = 'match';
      if (stateStep === 0 || stateStep === 2) pType = 'leaderTone';
      else if (stateStep === 1) pType = 'leaderBreak';
      else if (stateStep === 3) pType = 'visStart';
      else if (stateStep === 12) pType = 'visStop';
      patterns.push({ startIdx: absStart, endIdx: absEnd, type: pType, seqIdx: stateStep });
      if (stateStep === 3) {
        visStartT = freqs[absEnd - 1].time;
      }
      i = absEnd;
      stateStep++;

    } else if (step.type === 'visBit') {
      // 每个bit使用matchPattern匹配visBit_0和visBit_1
      console.log(`visBit[${visBitCount}] 开始匹配 i=${i} time=${freqs[i]?.time?.toFixed(1)}`);
      const m0 = matchInWindow(i, patternDefs.visBit_0);
      const m1 = matchInWindow(i, patternDefs.visBit_1);
      const has0 = m0.length > 0 && m0[0].start <= 10;
      const has1 = m1.length > 0 && m1[0].start <= 10;
      if (!has0 && !has1) {
        // visBit 无匹配 → 回退
        stateStep = 0;
        visBitCount = 0;
        i++;
        continue;
      }
      // 优先取匹配位置更靠前的；若都匹配则取start更小的
      let visBitType, absStart, absEnd, bitFreq;
      if (has0 && has1) {
        if (m0[0].start <= m1[0].start) {
          visBitType = 'visBit_0';
          absStart = i + m0[0].start;
          absEnd = i + m0[0].end;
          bitFreq = patternDefs.visBit_0.freq;
        } else {
          visBitType = 'visBit_1';
          absStart = i + m1[0].start;
          absEnd = i + m1[0].end;
          bitFreq = patternDefs.visBit_1.freq;
        }
      } else if (has0) {
        visBitType = 'visBit_0';
        absStart = i + m0[0].start;
        absEnd = i + m0[0].end;
        bitFreq = patternDefs.visBit_0.freq;
      } else {
        visBitType = 'visBit_1';
        absStart = i + m1[0].start;
        absEnd = i + m1[0].end;
        bitFreq = patternDefs.visBit_1.freq;
      }
      patterns.push({ startIdx: absStart, endIdx: absEnd, type: visBitType, bitIdx: visBitCount, freq: bitFreq });
      visBitCount++;
      i = absEnd;
      stateStep++;
    }

    // 检查是否完成整个 sequence_leaderVis
    if (stateStep >= sequence_leaderVis.length && visBitCount >= 7) {
      console.log(`✅ SEARCH完成 → 进入DECODE stateStep=${stateStep} visBitCount=${visBitCount} i=${i}/${freqs.length}`);
      visBitIdx = visBitCount;
      state = 'DECODE';
    } else if (stateStep >= sequence_leaderVis.length) {
      // 序列走完但 visBit 不够 → 回退
      console.log(`⚠️ SEARCH序列走完但visBit不够 visBitCount=${visBitCount} → 回退`);
      stateStep = 0;
      visBitCount = 0;
    }
  }
  if (state !== 'DECODE') {
    console.log(`⛔ SEARCH结束但未进入DECODE state=${state} i=${i}/${freqs.length} stateStep=${stateStep}`);
  }

  // ══════════════════════════════════════════════════════
  // 阶段2: DECODE — 执行 mode.sequence
  // ══════════════════════════════════════════════════════
  if (state === 'DECODE' && mode && mode.sequence) {
    console.log(`🔵 DECODE开始 i=${i} time=${freqs[i]?.time?.toFixed(1)}ms mode=${mode.name} seqLen=${mode.sequence.length}`);
    const fullSeq = mode.sequence;
    const decodeCtx = { visStartT, visBitIdx };
    let ci = i;
    for (let si = 0; si < fullSeq.length; si++) {
      const step = fullSeq[si];
      console.log(`  DECODE step[${si}] type=${step.type} ci=${ci}/${freqs.length} time=${freqs[ci]?.time?.toFixed(1)}ms`);
      if (step.type === 'match' || step.type === 'sync') {
        if (ci >= freqs.length) {
          console.log(`  ⛔ DECODE break: ci>=freqs.length at step[${si}]`);
          break;
        }
        ci = matchOrFallback(ci, step);
      } else if (step.type === 'color') {
        const dur = step.duration;
        const cStart = freqs[ci]?.time || 0;
        const cEnd = cStart + dur;
        let cEndIdx = ci;
        while (cEndIdx < freqs.length && freqs[cEndIdx].time < cEnd) cEndIdx++;
        if (cEndIdx <= ci) {
          if (ci < freqs.length) {
            patterns.push({ startIdx: ci, endIdx: freqs.length, type: 'color' });
            ci = freqs.length;
          }
          continue;
        }
        patterns.push({ startIdx: ci, endIdx: cEndIdx, type: 'color', color: step.color });
        ci = cEndIdx;
      } else if (step.type === 'loop') {
        const maxLoops = step.maxLoops || 9999;
        let loopCount = 0;
        while (loopCount < maxLoops && ci < freqs.length) {
          const [newI, ok] = execSequence(step.sequence, ci, decodeCtx);
          if (!ok || newI <= ci) {
            console.log(`  ⛔ DECODE loop break: ok=${ok} newI=${newI} ci=${ci} loopCount=${loopCount}`);
            break;
          }
          ci = newI;
          loopCount++;
        }
        if (ci >= freqs.length) {
          console.log(`  ⛔ DECODE loop结束: ci>=freqs.length, loopCount=${loopCount}`);
        }
      }
    }
    console.log(`🔵 DECODE结束 ci=${ci}/${freqs.length} (剩余${freqs.length - ci}) 原因: for循环正常结束(sequence走完)`);
    i = ci;
  }

  // 合并同类型连续 pattern
  // 注意：第一个状态机(SEARCH)不知道颜色分量，输出的 color 无 color 字段；
  // 第二个状态机(DECODE)才知道分量，输出的 color 带 color 字段（如 Y/Cr/Cb/R/G/B）。
  // 合并时 type 保持原始值（'color'），不把分量拼进 type；下游通过 color 字段区分分量。
  const merged = [];
  for (let si = 0; si < patterns.length; si++) {
    const s = patterns[si];
    const isVisBit = s.type === 'visBit_0' || s.type === 'visBit_1';
    const last = merged[merged.length - 1];
    // visBit 不参与合并（每个 bit 独立）；其余按 type+color 合并相邻同类型同分量段
    if (!isVisBit && last && last.type === s.type && last.color === s.color) {
      last.endIdx = s.endIdx;
      // 合并时保留第一个的 freqInfo（同类型段的理想频率应一致）
    } else {
      merged.push({ startIdx: s.startIdx, endIdx: s.endIdx, type: s.type, color: s.color, bitIdx: s.bitIdx, freq: s.freq, freqInfo: s.freqInfo });
    }
  }

  console.log('patterns:', merged);
  return { patterns: merged };
}
