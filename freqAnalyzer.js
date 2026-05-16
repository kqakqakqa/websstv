/**
 * 频率检测模块
 * 提供频率识别和检测功能，可复用于SSTV解码器
 *
 * 核心：match(freqs, targetFreq, freqTol, minDur, maxDur)
 *   输入频率数组片段, 输出所有匹配到的已结束片段 [{start, end}, ...]
 */

/**
 * 从音频样本中提取频率数据
 * @param {Float32Array} samples - 音频样本数据
 * @param {number} sr - 采样率
 * @returns {Array<{idx: number, freq: number, time: number}>} 频率数据数组（时间单位：毫秒）
 */
function audioToFreqs(samples, sr) {
  const freqs = [];
  let lastZero = -1;
  for (let i = 1; i < samples.length; i++) {
    if ((samples[i] >= 0 && samples[i - 1] < 0) || (samples[i] <= 0 && samples[i - 1] > 0)) {
      const mu = -samples[i - 1] / (samples[i] - samples[i - 1]);
      const zi = (i - 1) + mu;
      if (lastZero !== -1) {
        const hp = zi - lastZero;
        if (hp > 0) {
          const f = sr / (2 * hp);
          if (f >= 500 && f <= 5000) {
            freqs.push({ idx: zi, freq: f, time: (zi / sr) * 1000 });
          }
        }
      }
      lastZero = zi;
    }
  }
  return freqs;
}

/**
 * 通用 match：在频率数组片段中匹配目标频率的连续片段
 *
 * 扫描 freqs，找到所有连续的、频率在 targetFreq +/- freqTolerance 范围内的片段，
 * 且该片段已经结束（后面出现了不在范围内的样本）—— 被截断的末尾不算。
 *
 * @param {Array} freqs - 频率数据数组
 * @param {number} targetFreq - 目标频率 (Hz)
 * @param {number} freqTolerance - 频率容差 (Hz)
 * @param {number} minDuration - 最短持续时长（毫秒）
 * @param {number} maxDuration - 最长持续时长（毫秒）
 * @returns {Array<{start: number, end: number}>} 所有匹配片段（start/end 为 freqs 中的索引）
 */
function match(freqs, targetFreq, freqTolerance, minDuration, maxDuration) {
  const results = [];
  let runStart = -1;

  for (let j = 0; j < freqs.length; j++) {
    const inRange = Math.abs(freqs[j].freq - targetFreq) <= freqTolerance;

    if (inRange) {
      if (runStart < 0) runStart = j;
    } else {
      if (runStart >= 0) {
        // 片段已结束（有头有尾）
        const runEnd = j - 1;
        const runDur = freqs[runEnd].time - freqs[runStart].time;
        if (runDur >= minDuration && runDur <= maxDuration) {
          results.push({ start: runStart, end: runEnd });
        }
        runStart = -1;
      }
    }
  }
  // 末尾仍在范围内 → 被截断，不收录
  return results;
}

/**
 * 在时间点附近取平均频率
 * @param {Array} freqs - 频率数据数组
 * @param {number} time - 中心时间（毫秒）
 * @param {number} win - 窗口大小（毫秒）
 * @returns {number|null} 平均频率，如果无数据返回null
 */
function getAvgFreq(freqs, time, win) {
  let s = 0, c = 0;
  const t0 = time - win / 2, t1 = time + win / 2;
  let lo = 0, hi = freqs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    freqs[mid].time < t0 ? lo = mid + 1 : hi = mid;
  }
  for (let j = lo; j < freqs.length && freqs[j].time <= t1; j++) {
    s += freqs[j].freq;
    c++;
  }
  return c > 0 ? s / c : null;
}

// ES6模块导出
export {
  audioToFreqs,
  getAvgFreq,
  match
};