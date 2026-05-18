/**
 * 基于规则匹配频率 pattern (优化版)
 *
 * @param {Array} freqs - 频率数据数组
 * @param {{freqRange: [number,number], durationRange: [number,number,number?], matchRatio: number}} rule
 * @returns {Array<{start: number, end: number}>} 匹配片段（start/end 为 freqs 索引）
 */
function matchPattern(freqs, rule) {
  const { freqRange, durationRange, matchRatio } = rule;
  const [fLo, fHi] = freqRange;

  // 支持 [min, max] 或 [min, std, max] 设定
  const minDur = durationRange[0];
  const stdDur = durationRange.length === 3 ? durationRange[1] : (durationRange[0] + durationRange[1]) / 2;
  const maxDur = durationRange.length === 3 ? durationRange[2] : durationRange[1];

  const results = [];
  const inRange = new Uint8Array(freqs.length);
  for (let j = 0; j < freqs.length; j++) {
    inRange[j] = (freqs[j].freq >= fLo && freqs[j].freq <= fHi) ? 1 : 0;
  }

  let i = 0;
  while (i < freqs.length) {
    if (!inRange[i]) { i++; continue; }

    let j = i;
    let hitCount = 0;
    let bestEnd = -1;
    let minDiff = Infinity; // 用于寻找最接近标准时间（stdDur）的终点

    while (j < freqs.length) {
      if (inRange[j]) hitCount++;

      const total = j - i + 1;
      const ratio = hitCount / total;
      const dur = freqs[j].time - freqs[i].time;

      // 核心改进 3：硬性时间截断，绝对不允许超过 maxDur
      if (dur > maxDur) break;

      // 核心改进 1：只有当前点有效（inRange[j]）时，才考虑作为右边界候选
      if (ratio >= matchRatio && inRange[j] && dur >= minDur) {
        // 核心改进 4：通过计算与标准时长的偏差，寻找最匹配的脉冲长度
        const diff = Math.abs(dur - stdDur);
        if (diff < minDiff) {
          minDiff = diff;
          bestEnd = j;
        }
      }
      j++;
    }

    if (bestEnd >= 0) {
      let left = i, right = bestEnd;
      while (left < right && !inRange[left]) left++;
      while (right > left && !inRange[right]) right--;

      results.push({ start: left, end: right });
      // 核心改进 2：精准步进到当前匹配件的末尾之后，防止吞掉紧随其后的新信号
      i = right + 1;
    } else {
      i++;
    }
  }
  return results;
}

export { matchPattern };