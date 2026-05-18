import { sstvModes, visMap, freq_sync, freq_colorBlack, freq_colorWhite, freq_leaderTone, freq_visBit_0, freq_visBit_1, patternStyles, patternMatchRules } from './sstvModes.config.js';
import { audioToFreqs } from './audioToFreqs.js';
import { decodeSSTV } from './sstvDecoder.js';

// === DOM refs ===
const fileInput = document.getElementById('audioFile');
const freqCanvas = document.getElementById('freqCanvas');
const fctx = freqCanvas.getContext('2d');
const overlayCanvas = document.getElementById('overlayCanvas');
const octx = overlayCanvas.getContext('2d');
const imageCanvas = document.getElementById('imageCanvas');
const ictx = imageCanvas.getContext('2d');
const decodeBtn = document.getElementById('decodeBtn');

const manualMode = document.getElementById('manualMode');
const statusMsg = document.getElementById('statusMsg');

// 填充手动模式下拉 (按 system 分组)
const systems = [...new Set(sstvModes.map(m => m.system))];
systems.forEach(sys => {
  const og = document.createElement('optgroup'); og.label = sys;
  sstvModes.filter(m => m.system === sys).forEach(m => {
    const o = document.createElement('option'); o.value = m.vis;
    o.textContent = `${m.name} (${m.time}s, ${m.lines}×${m.cols})`;
    og.appendChild(o);
  });
  manualMode.appendChild(og);
});

let currentFreqData = null;
let detectedVis = null;
let selectedMode = null;
let isAutoMode = true;       // 是否自动模式

// === 音频加载 + 频率提取 ===
fileInput.addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  statusMsg.textContent = '⏳ 解码音频...'; statusMsg.textContent = '';
  const ab = await file.arrayBuffer();
  const actx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
  const buf = await actx.decodeAudioData(ab);
  const samples = buf.getChannelData(0);
  currentFreqData = { samples, sr: buf.sampleRate };
  detectedVis = null; selectedMode = null; isAutoMode = true;
  manualMode.value = ''; decodeBtn.disabled = false;
  renderFrequency(samples, buf.sampleRate);
  // 清除旧叠画
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  statusMsg.textContent = `✅ 已加载 ${(samples.length / buf.sampleRate).toFixed(1)}s, ${buf.sampleRate}Hz`;
});

function renderFrequency(samples, sr) {
  const totalDurationMs = (samples.length / sr) * 1000;

  // 画布宽度 = 每毫秒1像素，至少填满容器
  const canvasWidth = Math.max(800, Math.ceil(totalDurationMs));
  // 高度：频率区 300px + 时间轴区 40px
  const freqAreaH = 300, timeAxisH = 40;
  const canvasHeight = freqAreaH + timeAxisH;

  freqCanvas.width = canvasWidth;
  freqCanvas.height = canvasHeight;
  fctx.clearRect(0, 0, canvasWidth, canvasHeight);

  const minF = 1000, maxF = 2500;
  const freqs = audioToFreqs(samples, sr);

  // 频率曲线（只画在上方频率区）
  fctx.save();
  fctx.beginPath(); fctx.strokeStyle = '#0fc'; fctx.lineWidth = 1;
  let first = true;
  for (const p of freqs) {
    const x = (p.time / totalDurationMs) * canvasWidth;
    const y = freqAreaH - ((p.freq - minF) / (maxF - minF)) * freqAreaH;
    if (y < 0 || y > freqAreaH) { first = true; continue; }
    first ? fctx.moveTo(x, y) : fctx.lineTo(x, y); first = false;
  }
  fctx.stroke();
  fctx.restore();

  // 频率网格（只画在上方频率区）
  drawGrid(fctx, canvasWidth, freqAreaH, minF, maxF);

  // 时间轴（画在底部 40px 区域）
  drawTimeAxis(fctx, canvasWidth, freqAreaH, timeAxisH, totalDurationMs);

  // 频率区和时间轴区的分隔线
  fctx.strokeStyle = '#555';
  fctx.lineWidth = 1;
  fctx.beginPath();
  fctx.moveTo(0, freqAreaH);
  fctx.lineTo(canvasWidth, freqAreaH);
  fctx.stroke();

  freqCanvas._freqs = freqs;
  freqCanvas._totalDurationMs = totalDurationMs;
}

function drawGrid(ctx, w, h, min, max) {
  const lines = [
    { f: freq_sync, c: '#f44', l: `${freq_sync}Hz sync` },
    { f: freq_colorBlack, c: '#222', l: `${freq_colorBlack}Hz black` },
    { f: freq_leaderTone, c: '#48f', l: `${freq_leaderTone}Hz leader` },
    { f: freq_colorWhite, c: '#888', l: `${freq_colorWhite}Hz white` }
  ];
  ctx.setLineDash([4, 6]); ctx.font = '10px monospace';
  lines.forEach(({ f, c, l }) => {
    const y = h - ((f - min) / (max - min)) * h;
    ctx.strokeStyle = c; ctx.globalAlpha = 0.5;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = c; ctx.fillText(l, 8, y - 4);
  });
  ctx.setLineDash([]);
}

function drawTimeAxis(ctx, w, offsetY, axisH, totalDurationMs) {
  // 顶部细线
  ctx.strokeStyle = '#555';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, offsetY);
  ctx.lineTo(w, offsetY);
  ctx.stroke();

  // 计算刻度间隔
  const interval = 100;

  ctx.fillStyle = '#aaa';
  ctx.font = '10px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  for (let t = 0; t <= totalDurationMs; t += interval) {
    const x = (t / totalDurationMs) * w;

    // 刻度线
    ctx.strokeStyle = '#666';
    ctx.beginPath();
    ctx.moveTo(x, offsetY + 2);
    ctx.lineTo(x, offsetY + 10);
    ctx.stroke();

    // 标签
    const seconds = t / 1000;
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.round((seconds % 1) * 1000);
    const label = `${mins}:${secs.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`;
    ctx.fillText(label, x, offsetY + 12);
  }

  // 底部线
  ctx.strokeStyle = '#555';
  ctx.beginPath();
  ctx.moveTo(0, offsetY + axisH);
  ctx.lineTo(w, offsetY + axisH);
  ctx.stroke();
}

// === VIS 自动检测（解码时内部调用） ===
function autoDetectVIS() {
  if (!currentFreqData || !freqCanvas._freqs) return null;
  const defaultMode = sstvModes[0];
  const res = decodeSSTV(currentFreqData.samples, currentFreqData.sr, defaultMode, freqCanvas._freqs);
  if (res && res.visOverlay && res.visOverlay.leaderTonePatterns && res.visOverlay.leaderTonePatterns.length > 0) {
    detectedVis = extractVisCodeFromPatterns(res.visOverlay.visBitPatterns);
    drawOverlayPatterns(res);
    return res.autoDetectedMode || null;
  }
  return null;
}

function selectMode(mode) {
  selectedMode = mode; manualMode.value = mode.vis; decodeBtn.disabled = false;
  isAutoMode = false;
  statusMsg.textContent = `📌 手动: ${mode.name} (${mode.system}, ${mode.time}s, ${mode.lines}×${mode.cols}) — 点"解码为图片"`;
}
manualMode.addEventListener('change', () => {
  const vis = Number(manualMode.value);
  if (isNaN(vis)) {
    // 选择了"自动"
    isAutoMode = true;
    selectedMode = null;
    decodeBtn.disabled = false;
    statusMsg.textContent = '🔄 自动模式 — 解码时将自动检测 VIS';
    return;
  }
  isAutoMode = false;
  const modes = visMap.get(vis) || [];
  if (modes.length > 0) { selectMode(modes[0]); }
});

// === 解码按钮 ===
decodeBtn.addEventListener('click', () => {
  if (!currentFreqData) { statusMsg.textContent = '⚠️ 请先加载音频'; return; }
  const { samples, sr } = currentFreqData;

  // 自动模式：先检测 VIS 再解码
  let mode = selectedMode;
  if (isAutoMode) {
    statusMsg.textContent = '🔍 自动检测 VIS...';
    mode = autoDetectVIS();
    if (mode) {
      selectedMode = mode;
      decodeBtn.disabled = false;
      statusMsg.textContent = `✅ 自动检测: VIS → ${mode.name}`;
    } else {
      statusMsg.textContent = '⚠️ 未能检测到 VIS，请手动选择模式';
      return;
    }
  }
  if (!mode) { statusMsg.textContent = '⚠️ 请选择模式'; return; }

  statusMsg.textContent = `🖼️ 状态机流式解码中 ${mode.name}...`;

  setTimeout(() => {
    try {
      const imageData = decodeSSTV(samples, sr, mode, freqCanvas._freqs, !isAutoMode);
      if (imageData) {
        renderImage(imageData);
        drawOverlayPatterns(imageData);
        // 提取 VIS code 用于显示（7位数据码）
        const visCode = extractVisCodeFromPatterns(imageData.visOverlay?.visBitPatterns);
        const visBin = '0b' + visCode.toString(2).padStart(7, '0');
        statusMsg.textContent = `✅ 解码完成: VIS ${visBin}(${visCode}) ${mode.name} (${mode.lines}×${mode.cols})`;
      } else {
        statusMsg.textContent = '❌ 解码失败，数据不足';
      }
    } catch (err) {
      statusMsg.textContent = '❌ 解码出错: ' + err.message;
      console.error(err);
    }
  }, 50);
});

// === Canvas 渲染 ===
function renderImage(imageData) {
  imageCanvas.width = imageData.width;
  imageCanvas.height = imageData.height;
  ictx.putImageData(new ImageData(imageData.pixels, imageData.width, imageData.height), 0, 0);
}

// 在频率图上叠画解析范围
function drawOverlayPatterns(data) {
  if (!freqCanvas._totalDurationMs) return;

  overlayCanvas.width = freqCanvas.width;
  overlayCanvas.height = freqCanvas.height;
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  const canvasWidth = freqCanvas.width;
  const totalDurationMs = freqCanvas._totalDurationMs;
  const freqAreaH = 300;
  const minF = 1000, maxF = 2500;

  const freqToY = f => freqAreaH - ((f - minF) / (maxF - minF)) * freqAreaH;
  const allPatterns = [];

  // 辅助：从 range 生成 y0/y1
  const rangeY = (r) => ({
    y0: Math.max(0, freqToY(r[1])),
    y1: Math.min(freqAreaH, freqToY(r[0]))
  });

  // 状态机实时匹配到的行同步脉冲
  if (data.syncPatterns) {
    const { color, range } = patternStyles.sync;
    const y = rangeY(range);
    for (const p of data.syncPatterns) {
      allPatterns.push({ ...p, color, label: 'sync', ...y });
    }
  }

  // 状态机捕获到的图像前导信号
  if (data.visOverlay && data.visOverlay.leaderTonePatterns) {
    const { color, range } = patternStyles.leaderTone;
    const y = rangeY(range);
    for (const p of data.visOverlay.leaderTonePatterns) {
      allPatterns.push({ ...p, color, label: 'leaderTone', ...y });
    }
  }

  // VIS bit 段
  if (data.visOverlay && data.visOverlay.visBitPatterns) {
    for (const p of data.visOverlay.visBitPatterns) {
      const style = patternStyles[p.type] || patternStyles.visBit_0;
      const bitVal = p.type === 'visBit_1' ? '1' : '0';
      const bitLabel = `b${p.bitIdx}=${bitVal}`;
      allPatterns.push({ ...p, color: style.color, label: bitLabel, ...rangeY(style.range) });
    }
  }

  // VIS break
  if (data.visOverlay && data.visOverlay.leaderBreakPattern) {
    const { color, range } = patternStyles.leaderBreak;
    const y = rangeY(range);
    allPatterns.push({ ...data.visOverlay.leaderBreakPattern, color, label: 'break', ...y });
  }

  // VIS start
  if (data.visOverlay && data.visOverlay.visStartPattern) {
    const { color, range } = patternStyles.visStart;
    const y = rangeY(range);
    allPatterns.push({ ...data.visOverlay.visStartPattern, color, label: 'visStart', ...y });
  }

  // VIS stop
  if (data.visOverlay && data.visOverlay.visStopPattern) {
    const { color, range } = patternStyles.visStop;
    const y = rangeY(range);
    allPatterns.push({ ...data.visOverlay.visStopPattern, color, label: 'visStop', ...y });
  }

  // 颜色识别段（第二状态机已知具体颜色分量）
  if (data.colorPatterns) {
    for (const p of data.colorPatterns) {
      const cs = patternStyles['comp_' + (p.label || 'Y')] || patternStyles.color;
      const y = rangeY(cs.range);
      allPatterns.push({ ...p, color: cs.color, ...y });
    }
  }

  if (allPatterns.length === 0) return;

  octx.save();
  for (const p of allPatterns) {
    const x0 = (p.t0 / totalDurationMs) * canvasWidth;
    const x1 = (p.t1 / totalDurationMs) * canvasWidth;
    const w = Math.max(1, x1 - x0);
    const y = p.y0;
    const h = Math.max(1, p.y1 - p.y0);

    octx.fillStyle = p.color;
    octx.fillRect(x0, y, w, h);
  }

  // 在分量段顶部画文字标签
  octx.font = '9px monospace';
  octx.textAlign = 'center';
  octx.textBaseline = 'top';
  for (const p of allPatterns) {
    if (!p.label) continue;
    const x0 = (p.t0 / totalDurationMs) * canvasWidth;
    const x1 = (p.t1 / totalDurationMs) * canvasWidth;
    const w = x1 - x0;
    const cx = (x0 + x1) / 2;
    octx.save();
    octx.beginPath();
    octx.rect(x0, p.y0, w, p.y1 - p.y0);
    octx.clip();
    octx.fillStyle = '#aaa';
    if (w < 18) {
      octx.translate(cx, p.y0 + 4);
      octx.rotate(Math.PI / 2);
      octx.textAlign = 'left';
      octx.textBaseline = 'middle';
      octx.fillText(p.label, 0, 0);
    } else {
      const labelY = Math.max(2, p.y0 + 2);
      octx.fillText(p.label, cx, labelY);
    }
    octx.restore();
  }
  octx.restore();
}

// 从 visBitPatterns 提取 VIS 数据码值（7位，不含校验位）
function extractVisCodeFromPatterns(visBitPatterns) {
  if (!visBitPatterns || visBitPatterns.length < 7) return 0;
  const bits = visBitPatterns.map(p =>
    Math.abs(p.freq - freq_visBit_1) < Math.abs(p.freq - freq_visBit_0) ? 1 : 0
  );
  return (bits[0] << 6) | (bits[1] << 5) | (bits[2] << 4) | (bits[3] << 3) | (bits[4] << 2) | (bits[5] << 1) | bits[6];
}

