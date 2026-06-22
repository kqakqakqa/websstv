import { sstvModes, patterns } from './sstvModes.config.js';
export { sstvModes };

export function getModeInfo(mode) {
  let totalMs = 0;
  for (const step of mode.sequence) {
    if (step.type === 'loop') {
      let loopMs = 0;
      for (const s of step.sequence) {
        if (s.type === 'sync' || s.type === 'match') loopMs += s.pattern.duration;
        else if (s.type === 'color') loopMs += s.duration;
      }
      let nl = 0;
      for (const s of step.sequence) {
        if (s.type === 'color' && s.layout?.includes('newLine')) nl++;
      }
      totalMs += loopMs * Math.ceil(mode.lines / (nl || 1));
    } else if (step.type === 'sync' || step.type === 'match') {
      totalMs += step.pattern.duration;
    } else if (step.type === 'color') {
      totalMs += step.duration;
    }
  }
  return { duration: totalMs };
}

export async function encodeSSTV(musicSamples, musicSampleRate, mode, opts = {}) {
  // opts.normalize: 是否响度归一化
  // opts.carrier: 是否载波调制
  const doNormalize = opts.normalize !== false;
  const doCarrier = opts.carrier !== false;
  const audio = new Float32Array(musicSamples);
  // 1. 响度归一化（只对音乐）
  if (doNormalize) normalizeVolume(audio);
  // 1.5 用1900Hz载波调制音乐 + 叠加反相正弦波抵消溢出
  if (doCarrier) {
    const carrierFreq = 1900;
    for (let i = 0; i < audio.length; i++) {
      const sin = Math.sin(2 * Math.PI * carrierFreq / musicSampleRate * i);
      const carrier = 0.5 + 0.0 * sin;
      audio[i] = audio[i] * carrier - sin;
    }
  }
  // 2. 生成 VIS header 音频
  const visAudio = buildVIS(musicSampleRate, mode);
  // 3. 音乐拼在 VIS 后面，截断到 pattern 结束位置
  const sr = musicSampleRate;
  const info = getModeInfo(mode);
  const imageLen = Math.round(info.duration / 1000 * sr);
  const totalLen = visAudio.length + imageLen;
  const buf = new Float32Array(totalLen);
  buf.set(visAudio, 0);
  buf.set(audio.subarray(0, imageLen), visAudio.length);
  // 4. 算出 sync 时间位置，覆写
  const syncSegs = collectSyncSegments(mode);
  for (const seg of syncSegs) {
    const start = visAudio.length + Math.round(seg.startMs / 1000 * sr);
    const n = Math.round(seg.durationMs / 1000 * sr);
    let phase = start >= 2 ? Math.atan2(buf[start - 1], buf[start - 2]) : 0;
    for (let i = 0; i < n && start + i < buf.length; i++) {
      phase += 2 * Math.PI * seg.freq / sr;
      buf[start + i] = Math.sin(phase);
    }
  }
  return buf;
}

function buildVIS(sr, mode) {
  const parts = [];

  const tone = (freq, ms) => {
    const n = Math.round(ms / 1000 * sr);
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = Math.sin(2 * Math.PI * freq / sr * i);
    return f;
  };

  // leaderTone → leaderBreak → leaderTone → visStart
  parts.push(tone(patterns.leaderTone.freq, patterns.leaderTone.duration));
  parts.push(tone(patterns.leaderBreak.freq, patterns.leaderBreak.duration));
  parts.push(tone(patterns.leaderTone.freq, patterns.leaderTone.duration));
  parts.push(tone(patterns.visStart.freq, patterns.visStart.duration));

  // 8 VIS bits（时间顺序：先发数据码高到低，再发校验位）
  // mode.vis 格式：(数据码 << 1) | 校验位
  const data = mode.vis >> 1;
  for (let i = 6; i >= 0; i--) {
    parts.push(tone(((data >> i) & 1) ? patterns.visBit_1.freq : patterns.visBit_0.freq, 30));
  }
  // parity bit
  parts.push(tone((mode.vis & 1) ? patterns.visBit_1.freq : patterns.visBit_0.freq, 30));

  // visStop
  parts.push(tone(patterns.visStop.freq, patterns.visStop.duration));

  const totalLen = parts.reduce((s, p) => s + p.length, 0);
  const result = new Float32Array(totalLen);
  let off = 0;
  for (const p of parts) { result.set(p, off); off += p.length; }
  return result;
}

function collectSyncSegments(mode) {
  const segs = [];
  let t = 0;
  for (const step of mode.sequence) {
    if (step.type === 'loop') {
      let nl = 0;
      for (const s of step.sequence) {
        if (s.type === 'color' && s.layout?.includes('newLine')) nl++;
      }
      const iters = Math.ceil(mode.lines / (nl || 1));
      let loopMs = 0;
      for (const s of step.sequence) {
        if (s.type === 'sync' || s.type === 'match') loopMs += s.pattern.duration;
        else if (s.type === 'color') loopMs += s.duration;
      }
      for (let it = 0; it < iters; it++) {
        let lt = t;
        for (const s of step.sequence) {
          if (s.type === 'sync' || s.type === 'match') {
            segs.push({ startMs: lt, durationMs: s.pattern.duration, freq: s.pattern.freq });
          }
          lt += (s.type === 'sync' || s.type === 'match') ? s.pattern.duration : (s.type === 'color' ? s.duration : 0);
        }
        t += loopMs;
      }
    } else if (step.type === 'sync' || step.type === 'match') {
      segs.push({ startMs: t, durationMs: step.pattern.duration, freq: step.pattern.freq });
      t += step.pattern.duration;
    } else if (step.type === 'color') {
      t += step.duration;
    }
  }
  return segs;
}

// RMS 响度归一化：原地修改，目标 RMS 0.75，削波到 ±1.0
function normalizeVolume(samples) {
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) sumSq += samples[i] * samples[i];
  const rms = Math.sqrt(sumSq / samples.length);
  if (rms === 0) return;

  const scale = 0.75 / rms;
  for (let i = 0; i < samples.length; i++) samples[i] = Math.max(-1, Math.min(1, samples[i] * scale));
}

export { normalizeVolume };

export function createWavBlob(samples, sr) {
  const n = samples.length, ds = n * 2, ab = new ArrayBuffer(44 + ds), v = new DataView(ab);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); v.setUint32(4, 36 + ds, true); ws(8, 'WAVE'); ws(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  ws(36, 'data'); v.setUint32(40, ds, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767 | 0, true);
  return new Blob([ab], { type: 'audio/wav' });
}
