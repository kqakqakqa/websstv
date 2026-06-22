import { sstvModes, visMap, patterns as patternDefs, freq_colorBlack, freq_colorWhite } from './sstvModes.config.js';
import { audioToFreqs } from './audioToFreqs.js';
import { decodeSSTV } from './sstvDecoder.js';
import { freqThresholdK } from './matchPattern.js';
import { computeSpectrogram, energyToColor, FFT_SIZES } from './spectrogram.js';

// === DOM refs ===
const fileInput = document.getElementById('audioFile');
const freqContainer = document.getElementById('freqContainer');
const imageCanvas = document.getElementById('imageCanvas');
const ictx = imageCanvas.getContext('2d');
const saveBtn = document.getElementById('saveBtn');
const decodeBtn = document.getElementById('decodeBtn');

const manualMode = document.getElementById('manualMode');
const statusMsg = document.getElementById('statusMsg');

// 分段 canvas 相关
const SEGMENT_MAX_WIDTH = 16000; // 单段最大宽度，避免浏览器 canvas 尺寸限制
let segmentCanvases = []; // { freqCanvas, fctx, overlayCanvas, octx }

// 填充手动模式下拉 (按 system 分组)
const systems = [...new Set(sstvModes.map(m => m.system))];
systems.forEach(sys => {
  const og = document.createElement('optgroup'); og.label = sys;
  sstvModes.filter(m => m.system === sys).forEach(m => {
    const o = document.createElement('option'); o.value = m.vis;
    o.textContent = `${m.name} (${m.time / 1000}s, ${m.lines}×${m.cols})`;
    og.appendChild(o);
  });
  manualMode.appendChild(og);
});

let currentFreqData = null;
let detectedVis = null;
let selectedMode = null;
let isAutoMode = true;       // 是否自动模式
let showSpectrogram = false;
let cachedSpectrogram = null;
let cachedSpectrogramMaxLog = 0;

let curFftIdx = 6;
let curHopIdx = 5;
const getFftSize = () => FFT_SIZES[curFftIdx];
const getHopSize = () => FFT_SIZES[curHopIdx];

const freqResSlider = document.getElementById('freqResSlider');
const timeResSlider = document.getElementById('timeResSlider');
const freqResLabel = document.getElementById('freqResLabel');
const timeResLabel = document.getElementById('timeResLabel');
const specControls = document.getElementById('specControls');

function updateLabels() {
  const sr = currentFreqData?.sr || 48000;
  freqResLabel.textContent = (sr / getFftSize()).toFixed(1) + ' Hz';
  timeResLabel.textContent = (getHopSize() / sr * 1000).toFixed(1) + ' ms';
}

function syncHopMax() {
  timeResSlider.max = curFftIdx;
  if (curHopIdx > curFftIdx) {
    curHopIdx = curFftIdx;
    timeResSlider.value = curHopIdx;
  }
}

freqResSlider.addEventListener('input', () => {
  curFftIdx = +freqResSlider.value;
  syncHopMax();
  updateLabels();
  invalidateSpecAndRedraw();
});

timeResSlider.addEventListener('input', () => {
  curHopIdx = +timeResSlider.value;
  updateLabels();
  invalidateSpecAndRedraw();
});

function invalidateSpecAndRedraw() {
  cachedSpectrogram = null;
  if (showSpectrogram) {
    for (const seg of segmentCanvases) redrawFreqCanvas(seg);
  }
}

const spectrogramBtn = document.getElementById('spectrogramBtn');
spectrogramBtn.addEventListener('click', () => {
  if (!currentFreqData) { statusMsg.textContent = '⚠️ 请先加载音频'; return; }
  showSpectrogram = !showSpectrogram;
  spectrogramBtn.textContent = showSpectrogram ? '🎵 隐藏频谱' : '🎵 显示频谱';
  specControls.style.display = showSpectrogram ? 'flex' : 'none';
  if (showSpectrogram) { syncHopMax(); updateLabels(); }
  for (const seg of segmentCanvases) {
    redrawFreqCanvas(seg);
  }
});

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
  cachedSpectrogram = null;
  if (showSpectrogram) updateLabels();
  manualMode.value = ''; decodeBtn.disabled = false;
  renderFrequency(samples, buf.sampleRate);
  statusMsg.textContent = `✅ 已加载 ${(samples.length / buf.sampleRate).toFixed(1)}s, ${buf.sampleRate}Hz`;
});

function renderFrequency(samples, sr) {
  const totalDurationMs = (samples.length / sr) * 1000;
  const pxPerMs = 2;
  const totalWidth = Math.max(800, Math.ceil(totalDurationMs * pxPerMs));
  const freqAreaH = 600, timeAxisH = 80;
  const segH = freqAreaH + timeAxisH;

  const minF = 1000, maxF = 2500;
  const freqs = audioToFreqs(samples, sr);

  // 清除旧 canvas
  freqContainer.innerHTML = '';
  segmentCanvases = [];

  const segCount = Math.ceil(totalWidth / SEGMENT_MAX_WIDTH);

  for (let si = 0; si < segCount; si++) {
    const segStartX = si * SEGMENT_MAX_WIDTH;
    const segEndX = Math.min((si + 1) * SEGMENT_MAX_WIDTH, totalWidth);
    const segW = segEndX - segStartX;

    // 创建一对 canvas（频率 + 叠画）
    const wrapper = document.createElement('div');
    wrapper.className = 'freq-seg-wrapper';

    const fCan = document.createElement('canvas');
    fCan.width = segW;
    fCan.height = segH;

    const oCan = document.createElement('canvas');
    oCan.width = segW;
    oCan.height = segH;

    wrapper.appendChild(fCan);
    wrapper.appendChild(oCan);
    freqContainer.appendChild(wrapper);

    const fctx = fCan.getContext('2d');
    const octx = oCan.getContext('2d');

    segmentCanvases.push({
      freqCanvas: fCan, fctx,
      overlayCanvas: oCan, octx,
      segStartX, segW
    });
  }

  // 绘制所有 segment 的内容
  for (const seg of segmentCanvases) {
    const { fctx, segStartX, segW } = seg;

    // 频谱图背景（在频率曲线之前绘制）
    if (showSpectrogram) {
      drawSpectrogramOnCanvas(fctx, samples, sr, segStartX, segW, totalDurationMs, totalWidth, freqAreaH);
    }

    // 频率曲线
    fctx.save();
    fctx.beginPath(); fctx.strokeStyle = '#0fc'; fctx.lineWidth = 1;
    let first = true;
    for (const p of freqs) {
      const absX = (p.time / totalDurationMs) * totalWidth;
      if (absX < segStartX || absX > segStartX + segW) { first = true; continue; }
      const x = absX - segStartX;
      const y = freqAreaH - ((p.freq - minF) / (maxF - minF)) * freqAreaH;
      if (y < 0 || y > freqAreaH) { first = true; continue; }
      first ? fctx.moveTo(x, y) : fctx.lineTo(x, y); first = false;
    }
    fctx.stroke();
    fctx.restore();

    // 频率网格
    drawGrid(fctx, segW, freqAreaH, minF, maxF);

    // 时间轴（全局刻度，但只画落在本段内的）
    drawTimeAxisSegment(fctx, segW, freqAreaH, timeAxisH, totalDurationMs, totalWidth, segStartX);

    // 分隔线
    fctx.strokeStyle = '#555';
    fctx.lineWidth = 1;
    fctx.beginPath();
    fctx.moveTo(0, freqAreaH);
    fctx.lineTo(segW, freqAreaH);
    fctx.stroke();
  }

  // 保存全局数据到第一个 segment（兼容旧引用）
  if (segmentCanvases.length > 0) {
    segmentCanvases[0].freqCanvas._freqs = freqs;
    segmentCanvases[0].freqCanvas._totalDurationMs = totalDurationMs;
    segmentCanvases[0].freqCanvas._totalWidth = totalWidth;
  }
}

function drawSpectrogramOnCanvas(ctx, samples, sr, segStartX, segW, totalDurationMs, totalWidth, freqAreaH) {
  const fftSize = getFftSize();
  const hopSize = getHopSize();
  const specMinF = 500, specMaxF = 3500;
  const dispMinF = 1000, dispMaxF = 2500;

  if (!cachedSpectrogram || cachedSpectrogram.fftSize !== fftSize || cachedSpectrogram.hopSize !== hopSize) {
    cachedSpectrogram = computeSpectrogram(samples, sr, specMinF, specMaxF, fftSize, hopSize);

    let maxE = 0;
    for (const col of cachedSpectrogram.cols) {
      for (let i = 0; i < col.mag.length; i++) {
        if (col.mag[i] > maxE) maxE = col.mag[i];
      }
    }
    cachedSpectrogramMaxLog = maxE > 0 ? Math.log(1 + maxE) : 1;
  }

  const spec = cachedSpectrogram;
  const logMax = cachedSpectrogramMaxLog;
  const binHz = sr / fftSize;

  const pxPerMs = totalWidth / totalDurationMs;
  const colW = Math.max(2, hopSize / sr * 1000 * pxPerMs);

  const freqToY = f => freqAreaH - ((f - dispMinF) / (dispMaxF - dispMinF)) * freqAreaH;

  for (const col of spec.cols) {
    const absX = (col.timeMs / totalDurationMs) * totalWidth;
    if (absX < segStartX - colW || absX > segStartX + segW + colW) continue;

    const x = absX - segStartX;

    for (let k = 0; k < col.mag.length; k++) {
      const freq = (spec.minBin + k) * binHz;
      if (freq < dispMinF || freq > dispMaxF) continue;

      const logE = Math.log(1 + col.mag[k]);
      const e = logE / logMax;
      ctx.fillStyle = energyToColor(e);

      const yTop = freqToY(freq + binHz / 2);
      const yBot = freqToY(freq - binHz / 2);
      const y = Math.min(yTop, yBot);
      const h = Math.abs(yBot - yTop) + 1;
      ctx.fillRect(x - colW / 2, y, colW, h);
    }
  }
}

function redrawFreqCanvas(seg) {
  const { freqCanvas: fCan, fctx, segStartX, segW } = seg;
  const freqs = segmentCanvases[0].freqCanvas._freqs;
  const totalDurationMs = segmentCanvases[0].freqCanvas._totalDurationMs;
  const totalWidth = segmentCanvases[0].freqCanvas._totalWidth;
  const freqAreaH = 600;
  const minF = 1000, maxF = 2500;

  fctx.clearRect(0, 0, segW, fCan.height);

  // 频谱图背景
  if (showSpectrogram && currentFreqData) {
    drawSpectrogramOnCanvas(fctx, currentFreqData.samples, currentFreqData.sr, segStartX, segW, totalDurationMs, totalWidth, freqAreaH);
  }

  // 频率曲线
  fctx.save();
  fctx.beginPath(); fctx.strokeStyle = '#0fc'; fctx.lineWidth = 1;
  let first = true;
  for (const p of freqs) {
    const absX = (p.time / totalDurationMs) * totalWidth;
    if (absX < segStartX || absX > segStartX + segW) { first = true; continue; }
    const x = absX - segStartX;
    const y = freqAreaH - ((p.freq - minF) / (maxF - minF)) * freqAreaH;
    if (y < 0 || y > freqAreaH) { first = true; continue; }
    first ? fctx.moveTo(x, y) : fctx.lineTo(x, y); first = false;
  }
  fctx.stroke();
  fctx.restore();

  drawGrid(fctx, segW, freqAreaH, minF, maxF);
  drawTimeAxisSegment(fctx, segW, freqAreaH, 80, totalDurationMs, totalWidth, segStartX);

  fctx.strokeStyle = '#555';
  fctx.lineWidth = 1;
  fctx.beginPath();
  fctx.moveTo(0, freqAreaH);
  fctx.lineTo(segW, freqAreaH);
  fctx.stroke();
}

function drawTimeAxisSegment(ctx, w, offsetY, axisH, totalDurationMs, totalWidth, segStartX) {
  const segEndX = segStartX + w;
  const interval = 100;        // 大刻度间隔 100ms
  const subDivs = 20;          // 大刻度之间分20小格（每格5ms）
  const subInterval = interval / subDivs;
  const pxPerMs = totalWidth / totalDurationMs;
  const intervalPx = interval * pxPerMs;

  ctx.strokeStyle = '#555';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, offsetY);
  ctx.lineTo(w, offsetY);
  ctx.stroke();

  ctx.fillStyle = '#aaa';
  ctx.font = '20px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  for (let t = 0; t <= totalDurationMs; t += interval) {
    const absX = t * pxPerMs;
    // 左右各多画一个 interval 的范围，让跨边界的刻度也可见
    if (absX < segStartX - intervalPx || absX > segEndX + intervalPx) continue;
    const x = absX - segStartX;

    // 大刻度长竖线
    ctx.strokeStyle = '#666';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, offsetY + 2);
    ctx.lineTo(x, offsetY + 14);
    ctx.stroke();

    const seconds = t / 1000;
    const secs = Math.floor(seconds);
    const ms = Math.round((seconds % 1) * 1000);
    const label = `${secs}.${ms.toString().padStart(3, '0')}`;
    ctx.fillText(label, x, offsetY + 16);

    // 小刻度：在大刻度之间画20格，长/短线交替（10组长短对）
    if (t + interval <= totalDurationMs + subInterval) {
      for (let si = 1; si < subDivs; si++) {
        const subT = t + si * subInterval;
        const subAbsX = subT * pxPerMs;
        const subX = subAbsX - segStartX;
        if (subX < 0 || subX > w) continue;
        // 奇数格短线，偶数格中长线
        const isLong = (si % 2 === 0);
        ctx.strokeStyle = isLong ? '#555' : '#3a3a3a';
        ctx.lineWidth = isLong ? 1 : 0.6;
        const botY = offsetY + (isLong ? 10 : 5);
        ctx.beginPath();
        ctx.moveTo(subX, offsetY + 2);
        ctx.lineTo(subX, botY);
        ctx.stroke();
      }
    }
  }

  ctx.strokeStyle = '#555';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, offsetY + axisH);
  ctx.lineTo(w, offsetY + axisH);
  ctx.stroke();
}

function drawGrid(ctx, w, h, min, max) {
  const lines = [
    { f: 1200, c: '#f44', l: '1200Hz sync' },
    { f: 1500, c: '#222', l: '1500Hz black' },
    { f: 1900, c: '#48f', l: '1900Hz leader' },
    { f: 2300, c: '#888', l: '2300Hz white' }
  ];
  ctx.setLineDash([4, 6]); ctx.font = '20px monospace';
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
  ctx.font = '20px monospace';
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
    const secs = Math.floor(seconds);
    const ms = Math.round((seconds % 1) * 1000);
    const label = `${secs}.${ms.toString().padStart(3, '0')}`;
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
// 返回 { mode } 或 { visDetected: true } 或 null
function autoDetectVIS() {
  const firstSeg = segmentCanvases[0];
  if (!currentFreqData || !firstSeg || !firstSeg.freqCanvas._freqs) return null;
  const defaultMode = sstvModes[0];
  const res = decodeSSTV(currentFreqData.samples, currentFreqData.sr, defaultMode, firstSeg.freqCanvas._freqs);
  const hasVisSignal = res && res.visOverlay && res.visOverlay.matchPatterns && res.visOverlay.matchPatterns.length > 0;
  if (!hasVisSignal) return null;
  detectedVis = extractVisCodeFromVisBits(res.visOverlay.visPatterns);
  drawOverlayPatterns(res);
  if (res.visCode != null && visMap.has(res.visCode)) {
    return { mode: visMap.get(res.visCode)[0] };
  }
  return { visDetected: true, visCode: res.visCode };
}

function selectMode(mode) {
  selectedMode = mode; manualMode.value = mode.vis; decodeBtn.disabled = false;
  isAutoMode = false;
  statusMsg.textContent = `📌 手动: ${mode.name} (${mode.system}, ${mode.time / 1000}s, ${mode.lines}×${mode.cols}) — 点"解码为图片"`;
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
    const detectResult = autoDetectVIS();
    if (!detectResult) {
      statusMsg.textContent = '⚠️ 未检测到 VIS 信号，请手动选择模式';
      return;
    }
    if (detectResult.visDetected) {
      const vis7 = (detectResult.visCode ?? 0) >> 1;
      const visBin = '0b' + vis7.toString(2).padStart(7, '0');
      statusMsg.textContent = `⚠️ 检测到 VIS ${visBin}(${vis7}) 但未匹配已知模式，请手动选择`;
      return;
    }
    mode = detectResult.mode;
    selectedMode = mode;
    decodeBtn.disabled = false;
    statusMsg.textContent = `✅ 自动检测: VIS → ${mode.name}`;
  }
  if (!mode) { statusMsg.textContent = '⚠️ 请选择模式'; return; }

  statusMsg.textContent = `🖼️ 状态机流式解码中 ${mode.name}...`;

  setTimeout(() => {
    try {
      const firstSeg = segmentCanvases[0];
      const imageData = decodeSSTV(samples, sr, mode, firstSeg ? firstSeg.freqCanvas._freqs : null, !isAutoMode);
      if (imageData) {
        renderImage(imageData);
        drawOverlayPatterns(imageData);
        // vis8 = 8个电平 MSB-first 直接拼接，砍掉最低位(校验位)得 vis7 用于显示
        const vis8 = imageData.visCode ?? extractVisCodeFromVisBits(imageData.visOverlay?.visPatterns);
        const vis7 = vis8 >> 1;
        const visBin = '0b' + vis7.toString(2).padStart(7, '0');
        statusMsg.textContent = `✅ 解码完成: VIS ${visBin}(${vis7}) ${mode.name} (${mode.lines}×${mode.cols})`;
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
  saveBtn.disabled = false;
}

saveBtn.addEventListener('click', () => {
  const a = document.createElement('a');
  a.download = 'sstv_decoded.png';
  a.href = imageCanvas.toDataURL('image/png');
  a.click();
});

// 在频率图上叠画解析范围
// 数据来源：decodeSSTV() 先调用 freqsToPatterns() 产出所有 patterns，
// 再由 buildVisOverlayFromPatterns() 提取 matchPatterns(leader/vis/sync/gap) + visPatterns，
// 以及 patternsToPixels() 提取 colorPatterns，最终在此统一绘制。
// 除 color 外的 pattern 类型（leaderTone/leaderBreak/visStart/visStop/visBit/sync/gap）都会画出色块和标签。

// 从 mode.sequence 提取颜色分量的循环节（扁平化，保留 layout），与 patternsToPixels 保持一致
function extractColorCycle(mode) {
  const steps = [];
  function walk(seq) {
    for (const s of seq) {
      if (s.type === 'color') steps.push(s);
      else if (s.type === 'loop') walk(s.sequence);
    }
  }
  walk(mode.sequence);
  return steps;
}

function drawOverlayPatterns(data) {
  const firstSeg = segmentCanvases[0];
  if (!firstSeg || !firstSeg.freqCanvas._totalDurationMs) return;

  const totalDurationMs = firstSeg.freqCanvas._totalDurationMs;
  const totalWidth = firstSeg.freqCanvas._totalWidth || firstSeg.freqCanvas.width;
  const freqAreaH = 600;
  const minF = 1000, maxF = 2500;

  const freqToY = f => freqAreaH - ((f - minF) / (maxF - minF)) * freqAreaH;
  const allPatterns = [];

  const rangeY = (r) => ({
    y0: Math.max(0, freqToY(r[1])),
    y1: Math.min(freqAreaH, freqToY(r[0]))
  });

  function freqInfoToRange(fi) {
    if (fi && fi.freqThreshold) return fi.freqThreshold;
    if (!fi || fi.freq == null) return [minF, maxF];
    const f = fi.freq;
    return [f / freqThresholdK, f * freqThresholdK];
  }

  function pushOverlayItem(p, extra) {
    const style = p.style || {};
    const color = style.color || '#ffffff44';
    const r = freqInfoToRange(p.freqInfo);
    const y = rangeY(r);
    allPatterns.push({ t0: p.t0, t1: p.t1, color, label: extra?.label || p.name, ...y });
  }

  if (data.visOverlay && data.visOverlay.matchPatterns) {
    for (const p of data.visOverlay.matchPatterns) {
      pushOverlayItem(p, { label: p.name || 'match' });
    }
  }
  if (data.visOverlay && data.visOverlay.visPatterns) {
    for (const p of data.visOverlay.visPatterns) {
      pushOverlayItem(p, { label: 'visBit' });
    }
  }
  if (data.annotation) {
    // 从 mode.sequence 提取颜色循环节（与 patternsToPixels 保持一致）
    const mode = data.autoDetectedMode;
    const cycle = mode ? extractColorCycle(mode) : [];
    let rowIdx = -1;
    let cycleIdx = 0;
    for (const p of data.annotation) {
      if (p.type !== 'color') continue;
      const t0 = p.startIdx != null ? data._freqs?.[p.startIdx]?.time : null;
      const t1 = p.endIdx != null ? data._freqs?.[p.endIdx - 1]?.time : null;
      if (t0 == null || t1 == null) continue;
      const ch = p.color;
      const style = (ch && patternDefs['color_' + ch]) ? patternDefs['color_' + ch].displayStyle : null;
      // 按 cycle 顺序确定行号
      const stepInfo = cycle.length > 0 ? cycle[cycleIdx % cycle.length] : null;
      cycleIdx++;
      const layout = stepInfo?.layout || [];
      if (layout.includes('newLine')) {
        rowIdx++;
        if (rowIdx >= (mode?.lines || Infinity)) break;
      }
      if (rowIdx < 0) rowIdx = 0;
      // 标签：颜色:行号，跨行显示多行
      let label = ch;
      if (layout.includes('crossNextLine')) {
        label = ch + ':' + (rowIdx + 1) + ',' + (rowIdx + 2);
      } else if (layout.includes('crossPrevLine')) {
        label = ch + ':' + rowIdx + ',' + (rowIdx + 1);
      } else {
        label = ch + ':' + (rowIdx + 1);
      }
      pushOverlayItem({ t0, t1, style, freqInfo: { freqThreshold: [freq_colorBlack, freq_colorWhite] } }, { label });
    }
  }

  if (allPatterns.length === 0) return;

  // 绘制到每个分段
  for (const seg of segmentCanvases) {
    const { overlayCanvas: oCan, octx, segStartX, segW } = seg;
    octx.clearRect(0, 0, segW, oCan.height);
    octx.save();

    for (const p of allPatterns) {
      const absX0 = (p.t0 / totalDurationMs) * totalWidth;
      const absX1 = (p.t1 / totalDurationMs) * totalWidth;
      if (absX1 < segStartX || absX0 > segStartX + segW) continue;

      const x0 = Math.max(0, absX0 - segStartX);
      const x1 = Math.min(segW, absX1 - segStartX);
      const w = Math.max(1, x1 - x0);
      const y = p.y0;
      const h = Math.max(1, p.y1 - p.y0);

      octx.fillStyle = p.color;
      octx.fillRect(x0, y, w, h);
    }

    // 标签：斜30°向右下，起点在色块顶边中点，不裁剪可超出色块
    octx.font = '18px monospace';
    octx.textAlign = 'left';
    octx.textBaseline = 'top';
    for (const p of allPatterns) {
      if (!p.label) continue;
      const absX0 = (p.t0 / totalDurationMs) * totalWidth;
      const absX1 = (p.t1 / totalDurationMs) * totalWidth;
      if (absX1 < segStartX || absX0 > segStartX + segW) continue;

      const x0 = Math.max(0, absX0 - segStartX);
      const x1 = Math.min(segW, absX1 - segStartX);
      const cx = (x0 + x1) / 2;

      octx.save();
      octx.translate(cx, p.y0);
      octx.rotate(Math.PI / 6); // 斜30°
      octx.fillStyle = '#aaa';
      octx.fillText(p.label, 0, 0);
      octx.restore();
    }
    octx.restore();
  }
}

// 返回 8 位 VIS code（8 个电平按时间顺序 MSB-first 直接拼成数值），与 config 一致
function extractVisCodeFromVisBits(visBitPatterns) {
  if (!visBitPatterns || visBitPatterns.length < 7) return 0;
  const sorted = [...visBitPatterns].sort((a, b) => (a.bitIdx ?? 0) - (b.bitIdx ?? 0));
  const bits = sorted.map(p =>
    Math.abs(p.freq - patternDefs.visBit_1.freq) > Math.abs(p.freq - patternDefs.visBit_0.freq) ? 0 : 1
  );
  let result = 0;
  for (let i = 0; i < bits.length && i < 8; i++) {
    result |= bits[i] << (7 - i);
  }
  return result;
}

