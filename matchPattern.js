/**
 * 基于规则匹配频率 pattern (优化版)
 *
 * @param {Array} freqs - 频率数据数组
 * @param {{freq: number, duration: number, freqThreshold?: [number,number], matchRatio?: number}} pattern
 * @param {number} pointerIndex - 调用方的指针在 freqs 中的位置（用于确定 initial 搜索起点）
 * @returns {Array<{start: number, end: number}>} 匹配片段（start/end 为 freqs 索引）
 */

// 默认频率阈值系数：pattern 未指定 freqThreshold 时，用 [freq / K, freq * K]
// 匹配和绘制 overlay 共用同一阈值
const freqThresholdK = 1.05;

function matchPattern(freqs, pattern, pointerIndex = 0) {
  const { freq, duration } = pattern;
  const freqThreshold = pattern.freqThreshold || [freq / freqThresholdK, freq * freqThresholdK];
  const matchRatio = pattern.matchRatio ?? 0.75;
  const [fLo, fHi] = freqThreshold;

  const inRange = new Uint8Array(freqs.length);
  for (let j = 0; j < freqs.length; j++) {
    inRange[j] = (freqs[j].freq >= fLo && freqs[j].freq <= fHi) ? 1 : 0;
  }

  console.log(`matchPattern freq:${freq.toFixed(1)}Hz [${fLo.toFixed(1)}Hz,${fHi.toFixed(1)}Hz], matchRatio:${matchRatio}, dur:${duration}ms, inputLen:${freqs.length}, iPointer:${pointerIndex}, tPointer:${freqs[pointerIndex]?.time?.toFixed(1)}ms, tRange:[${freqs[0]?.time?.toFixed(1)}ms,${freqs[freqs.length - 1]?.time?.toFixed(1)}ms]`);

  // 从 pointerIndex 位置开始搜索 initial，而非从 0 开始
  let i = pointerIndex;
  while (i < freqs.length) {
    if (!inRange[i]) { i++; continue; }

    const tStart = freqs[i].time;
    const tEnd = tStart + duration;
    if (tEnd > freqs[freqs.length - 1].time) break;

    // ═══════════════════════════════════════════════════════════════
    // 贪心步进搜索机制：
    //
    // 以初始命中点 i 为中心，分别向左和向右步进搜索更优的窗口起点。
    // 步长 stepMs = 0.5% × duration（如 300ms→1.5ms）。
    //
    // 搜索过程（以向左为例）：
    //   1. 从当前点向左找到距离 ≥ stepMs 的下一个采样点，作为候选起点
    //   2. 以该候选起点拉 duration 宽度的窗口，计算 score
    //      score = (mean - variance) × positionWeight
    //      positionWeight 的正态分布始终以初始命中点 i 的时间戳为中心（μ=0）
    //      即偏移越大惩罚越重，防止漂移到同频的其他 pattern
    //   3. 比较：如果新候选的 score > 当前 matchedScore，更新 matchedStart，
    //      并继续向左步进；否则停止向左搜索
    //   4. 停止条件（任一满足即停）：
    //      a. 新候选的 score 不再提升（贪心停止）
    //      b. 窗口的 matchRatio < 设定阈值（掉出匹配）
    //      c. 候选起点掉出 inRange（遇到杂音）
    //      d. 窗口超出 freqs 时间范围
    //
    // 向右搜索同理。最终 matchedStart 是左右各自贪心收敛后的最优位置。
    //
    // 惩罚正态分布参数：
    //   μ=0（初始命中点为零偏移期望）
    //   σ = 1.00 × duration / 1.96（毫秒）
    //   σ 推导：假设偏移超过 ±100%duration 的概率为 5%（双侧尾部），
    //   查标准正态分布表 z₀.₀₂₅=1.96，故 σ = 100%duration / 1.96
    //   对 300ms pattern：σ≈76.5ms, stepMs=1.5ms
    //   offsetMs=0    → weight=1.0
    //   offsetMs=±σ   → weight≈0.607
    //   offsetMs=±2σ  → weight≈0.135
    //
    // 优势：
    //   - 步长 0.5%duration 足够细，不会遗漏最佳起点
    //   - 贪心停止避免无意义扫描，且不会被远处同频段吸引
    //   - 遇到杂音（inRange=0）自然停止，不跨越干扰
    //   - 无硬边界，纯信号段长时能充分搜索，杂音多时尽早收敛
    // ═══════════════════════════════════════════════════════════════
    let matchedStart = i;
    let matchedScore = -Infinity;
    const sigma = 1.00 * duration / 1.96;
    const stepMs = 0.005 * duration; // 步长 0.5% × duration

    // 计算给定起点 cs 的窗口 score（偏移惩罚以初始 i 为中心）
    function evalWindow(cs) {
      const candTStart = freqs[cs].time;
      const candTEnd = candTStart + duration;
      if (candTStart < freqs[0].time || candTEnd > freqs[freqs.length - 1].time) return null;
      let ce = cs;
      while (ce < freqs.length && freqs[ce].time <= candTEnd) ce++;
      ce--;
      if (ce < cs) return null;
      const candLen = ce - cs + 1;
      let sum = 0;
      for (let k = cs; k <= ce; k++) sum += inRange[k];
      const mean = sum / candLen;
      const ratio = mean; // mean 即命中率
      if (ratio < matchRatio) return null;
      let variance = 0;
      for (let k = cs; k <= ce; k++) variance += (inRange[k] - mean) * (inRange[k] - mean);
      variance /= candLen;
      const offsetMs = candTStart - tStart; // 偏移以初始命中点为中心
      const positionWeight = Math.exp(-(offsetMs * offsetMs) / (2 * sigma * sigma));
      const score = (mean - variance) * positionWeight;
      return { score, cs, ce, mean, ratio, offsetMs };
    }

    // 初始窗口（贪心前 matched）
    const matchedInitial = { cs: i, ce: null };
    {
      const r = evalWindow(i);
      if (!r) {
        i++;
        continue;
      }
      console.log(`\tmatched rel_iRange:[${r.cs},${r.ce}] tRange:[${freqs[r.cs]?.time?.toFixed(1)}ms,${freqs[r.ce]?.time?.toFixed(1)}ms] score:${r.score.toFixed(4)}`);
      matchedScore = r.score;
      matchedStart = r.cs;
      matchedInitial.cs = r.cs;
      matchedInitial.ce = r.ce;
    }

    // 向左贪心步进
    {
      let prevScore = matchedScore;
      let cur = i;
      while (cur > 0) {
        // 向左找到距离 ≥ stepMs 的下一个 inRange=1 的点
        const targetTime = freqs[cur].time - stepMs;
        let next = cur - 1;
        while (next >= 0 && freqs[next].time > targetTime) next--;
        if (next < 0 || !inRange[next]) break; // 掉出 inRange，停止
        const r = evalWindow(next);
        if (!r) break; // 窗口不达标，停止
        if (r.score <= prevScore) break; // 贪心：不再提升，停止
        prevScore = r.score;
        if (r.score > matchedScore) {
          matchedScore = r.score;
          matchedStart = r.cs;
        }
        cur = next;
      }
    }

    // 向右贪心步进
    {
      let prevScore = matchedScore;
      let cur = i;
      while (cur < freqs.length - 1) {
        // 向右找到距离 ≥ stepMs 的下一个 inRange=1 的点
        const targetTime = freqs[cur].time + stepMs;
        let next = cur + 1;
        while (next < freqs.length && freqs[next].time < targetTime) next++;
        if (next >= freqs.length || !inRange[next]) break; // 掉出 inRange，停止
        const r = evalWindow(next);
        if (!r) break; // 窗口不达标，停止
        if (r.score <= prevScore) break; // 贪心：不再提升，停止
        prevScore = r.score;
        if (r.score > matchedScore) {
          matchedScore = r.score;
          matchedStart = r.cs;
        }
        cur = next;
      }
    }

    // 用 evalWindow 做最终验证，同时获取 end 索引
    const greedy = evalWindow(matchedStart);
    if (greedy) {
      // ═══════════════════════════════════════════════════════════════
      // 向左扩展填补空隙：
      //   匹配成功后，由于 matchPattern 被 matchInWindow 在有限视野窗口内调用，
      //   下游 freqsToPatterns 用匹配结果的 end 作为下一次匹配的起点，
      //   但两次匹配之间可能产生无法填入 color 的空隙格子。
      //
      //   例如连续匹配 1900Hz→1200Hz→1900Hz 时：
      //     第1次 1900Hz 匹配 tRange:[1195.0ms, 1494.9ms] end=1139
      //     第2次 1200Hz 匹配 tRange:[1499.8ms, 1509.6ms] start=18
      //     第3次 1900Hz 匹配 tRange:[1495.1ms, 1795.1ms] start=0
      //     第3次匹配的起始时间(1495.1ms) 早于 第2次匹配的起始时间(1499.8ms)，
      //     说明第1次和第2次之间有无法匹配的空隙，而第3次向左贪心又跨越了第2次的边界。
      //
      //   解决方案：匹配成功后，向左扩展 start 索引，吃掉前面的空隙格子
      //   （即那些不在任何 pattern 中、又不够填入 color 的中间格子），
      //   让最终的 start 对齐到上一个匹配的 end 或空隙的起点。
      //   没匹配到则按原逻辑（返回空数组）。
      // ═══════════════════════════════════════════════════════════════
      const adjustedStart = 0; // 向左吞并到切片起点，占满所有空隙
      console.log(`\tadjusted rel_iRange:[${adjustedStart},${greedy.ce}] tRange:[${freqs[adjustedStart]?.time?.toFixed(1)}ms,${freqs[greedy.ce]?.time?.toFixed(1)}ms], greedBest:[${greedy.cs},${greedy.ce}] tRange:[${freqs[greedy.cs]?.time?.toFixed(1)}ms,${freqs[greedy.ce]?.time?.toFixed(1)}ms] score:${greedy.score.toFixed(4)}`);
      return [{ start: adjustedStart, end: greedy.ce, matchedStart: matchedInitial.cs, matchedEnd: matchedInitial.ce }];
    } else {
      i++;
    }
  }
  console.log(`\t未找到匹配的 initial`);
  return [];
}

export { matchPattern, freqThresholdK };