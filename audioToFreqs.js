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

export {
  audioToFreqs,
};