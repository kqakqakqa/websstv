// SSTV 页面逻辑 — DOM 交互、Canvas 渲染、状态管理
import { sstvModes, visMap, freq_sync, freq_black, freq_white, freq_leader } from './sstvModes.config.js';
import { audioToFreqs } from './freqAnalyzer.js';
import { decodeSSTV } from './sstvDecoder.js'; // 移除了不再单独导出的 detectVIS

// ═══════════════════════════════════════════
// 2. DOM refs
// ═══════════════════════════════════════════
const fileInput = document.getElementById('audioFile');
const freqCanvas = document.getElementById('freqCanvas');
const fctx = freqCanvas.getContext('2d');
const overlayCanvas = document.getElementById('overlayCanvas');
const octx = overlayCanvas.getContext('2d');
const imageCanvas = document.getElementById('imageCanvas');
const ictx = imageCanvas.getContext('2d');
const detectBtn = document.getElementById('detectBtn');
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

// ═══════════════════════════════════════════
// 3. 音频加载 + 频率提取
// ═══════════════════════════════════════════
fileInput.addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  statusMsg.textContent = '⏳ 解码音频...'; statusMsg.textContent = '';
  const ab = await file.arrayBuffer();
  const actx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
  const buf = await actx.decodeAudioData(ab);
  const samples = buf.getChannelData(0);
  currentFreqData = { samples, sr: buf.sampleRate };
  detectedVis = null; selectedMode = null;
  manualMode.value = ''; decodeBtn.disabled = true;
  renderFrequency(samples, buf.sampleRate);
  // 清除旧叠画
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  detectBtn.disabled = false;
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

  // ── 频率曲线（只画在上方频率区） ──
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

  // ── 频率网格（只画在上方频率区） ──
  drawGrid(fctx, canvasWidth, freqAreaH, minF, maxF);

  // ── 时间轴（画在底部 40px 区域） ──
  drawTimeAxis(fctx, canvasWidth, freqAreaH, timeAxisH, totalDurationMs);

  // ── 频率区和时间轴区的分隔线 ──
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
    { f: freq_black, c: '#222', l: `${freq_black}Hz black` },
    { f: freq_leader, c: '#48f', l: `${freq_leader}Hz leader` },
    { f: freq_white, c: '#888', l: `${freq_white}Hz white` }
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

// ═══════════════════════════════════════════
// 4. VIS 检测 / 模式选择
// ═══════════════════════════════════════════
detectBtn.addEventListener('click', () => {
  if (!currentFreqData || !freqCanvas._freqs) { statusMsg.textContent = '⚠️ 请先加载音频'; return; }
  statusMsg.textContent = '🔍 正在通过状态机预解码识别 VIS...';

  // 状态机引擎内部已经集成了全局 Leader 检测，这里通过虚拟一个默认模式进行流式扫描
  const virtualMode = { headerLines: 0, lines: 1, cols: 160, syncMs: 9, format: 'BW', compMs: [100] };
  const res = decodeSSTV(currentFreqData.samples, currentFreqData.sr, virtualMode, freqCanvas._freqs);

  // 提取扫描中抓取到的状态机同步段
  if (res && res.syncSegments && res.syncSegments.length > 0) {
    statusMsg.textContent = `✅ 状态机就绪，已成功定位图像起始同步信号！请选择模式进行画面恢复。`;
    drawOverlaySegments(res);
  } else {
    detectedVis = null;
    statusMsg.textContent = '⚠️ 未能自动捕捉到同步特征，请手动选择模式后直接解码';
  }
});

function selectMode(mode) {
  selectedMode = mode; manualMode.value = mode.vis; decodeBtn.disabled = false;
  statusMsg.textContent = `📌 已选: ${mode.name} (${mode.system}, ${mode.time}s, ${mode.lines}×${m.cols}) — 点"解码为图片"`;
}
manualMode.addEventListener('change', () => {
  const vis = Number(manualMode.value); if (isNaN(vis)) { selectedMode = null; decodeBtn.disabled = true; return; }
  const modes = visMap.get(vis) || []; if (modes.length > 0) { selectMode(modes[0]); }
});

// ═══════════════════════════════════════════
// 5. 解码按钮
// ═══════════════════════════════════════════
decodeBtn.addEventListener('click', () => {
  if (!currentFreqData || !selectedMode) { statusMsg.textContent = '⚠️ 请先加载音频并选择模式'; return; }
  const { samples, sr } = currentFreqData;
  const mode = selectedMode;

  statusMsg.textContent = `🖼️ 状态机流式解码中 ${mode.name}...`;

  setTimeout(() => {
    try {
      const imageData = decodeSSTV(samples, sr, mode, freqCanvas._freqs);
      if (imageData) {
        renderImage(imageData);
        drawOverlaySegments(imageData);
        statusMsg.textContent = `✅ 解码完成: ${mode.name} (${mode.lines}×${mode.cols})`;
      } else {
        statusMsg.textContent = '❌ 解码失败，数据不足';
      }
    } catch (err) {
      statusMsg.textContent = '❌ 解码出错: ' + err.message;
      console.error(err);
    }
  }, 50);
});

// ═══════════════════════════════════════════
// 6. Canvas 渲染
// ═══════════════════════════════════════════
function renderImage(imageData) {
  imageCanvas.width = imageData.width;
  imageCanvas.height = imageData.height;
  ictx.putImageData(new ImageData(imageData.pixels, imageData.width, imageData.height), 0, 0);
}

/**
 * 在频率图上叠画解析范围
 */
function drawOverlaySegments(data) {
  if (!freqCanvas._totalDurationMs) return;

  overlayCanvas.width = freqCanvas.width;
  overlayCanvas.height = freqCanvas.height;
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  const canvasWidth = freqCanvas.width;
  const totalDurationMs = freqCanvas._totalDurationMs;
  const freqAreaH = 300;
  const minF = 1000, maxF = 2500;

  const freqToY = f => freqAreaH - ((f - minF) / (maxF - minF)) * freqAreaH;
  const allSegments = [];

  // 状态机实时匹配到的行同步脉冲 (1200Hz ± 250)
  if (data.syncSegments) {
    for (const seg of data.syncSegments) {
      allSegments.push({
        ...seg,
        color: 'rgba(255, 68, 68, 0.4)',
        label: 'sync',
        y0: Math.max(0, freqToY(1200 + 250)),
        y1: Math.min(freqAreaH, freqToY(1200 - 250))
      });
    }
  }

  // 状态机捕获到的图像前导信号
  if (data.visOverlay && data.visOverlay.leaderSegments) {
    for (const seg of data.visOverlay.leaderSegments) {
      allSegments.push({
        ...seg,
        color: 'rgba(72, 128, 255, 0.35)',
        label: 'leader',
        y0: Math.max(0, freqToY(1900 + 150)),
        y1: Math.min(freqAreaH, freqToY(1900 - 150))
      });
    }
  }

  if (allSegments.length === 0) return;

  octx.save();
  for (const seg of allSegments) {
    const x0 = (seg.t0 / totalDurationMs) * canvasWidth;
    const x1 = (seg.t1 / totalDurationMs) * canvasWidth;
    const w = Math.max(1, x1 - x0);
    const y = seg.y0;
    const h = Math.max(1, seg.y1 - seg.y0);

    octx.fillStyle = seg.color;
    octx.fillRect(x0, y, w, h);

    octx.strokeStyle = seg.color.replace(/[\d.]+\)$/, '0.7)');
    octx.lineWidth = 0.5;
    octx.strokeRect(x0, y, w, h);
  }
  octx.restore();
}