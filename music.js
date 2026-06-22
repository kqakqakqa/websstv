import { sstvModes, encodeSSTV, getModeInfo, createWavBlob, normalizeVolume } from './sstvEncoder.js';

const fileInput = document.getElementById('musicFile');
const modeSelect = document.getElementById('sstvMode');
const modeInfoEl = document.getElementById('modeInfo');
const filterBtn = document.getElementById('filterBtn');
const generateBtn = document.getElementById('generateBtn');
const normalizeToggle = document.getElementById('normalizeToggle');
const carrierToggle = document.getElementById('carrierToggle');
const statusMsg = document.getElementById('statusMsg');
const audioPlayer = document.getElementById('audioPlayer');
const downloadBtn = document.getElementById('downloadBtn');

let musicSamples = null, musicSampleRate = null, lastBlob = null;

const systems = [...new Set(sstvModes.map(m => m.system))];
systems.forEach(sys => {
  const og = document.createElement('optgroup'); og.label = sys;
  sstvModes.filter(m => m.system === sys).forEach(m => {
    const o = document.createElement('option'); o.value = m.vis;
    const info = getModeInfo(m);
    o.textContent = `${m.name} (${(info.duration / 1000).toFixed(1)}s, ${m.cols}×${m.lines})`;
    og.appendChild(o);
  });
  modeSelect.appendChild(og);
});

modeSelect.addEventListener('change', () => {
  const mode = sstvModes.find(m => m.vis === Number(modeSelect.value));
  if (!mode) return;
  const info = getModeInfo(mode);
  modeInfoEl.textContent = `${mode.cols}×${mode.lines}, ${(info.duration / 1000).toFixed(1)}s`;
});
modeSelect.dispatchEvent(new Event('change'));

fileInput.addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  statusMsg.textContent = '⏳ 加载中...';
  const ab = await file.arrayBuffer();
  const buf = await new AudioContext().decodeAudioData(ab);
  musicSamples = buf.getChannelData(0);
  musicSampleRate = buf.sampleRate;
  statusMsg.textContent = `✅ ${file.name} (${(musicSamples.length / musicSampleRate).toFixed(1)}s)`;
  generateBtn.disabled = false;
  filterBtn.disabled = false;
});

filterBtn.addEventListener('click', async () => {
  if (!musicSamples) return;
  filterBtn.disabled = true;
  statusMsg.textContent = '⏳ 滤波中...';
  setTimeout(async () => {
    try {
      const samples = new Float32Array(musicSamples);
      if (normalizeToggle.checked) normalizeVolume(samples);
      lastBlob = createWavBlob(samples, musicSampleRate);
      audioPlayer.src = URL.createObjectURL(lastBlob);
      downloadBtn.disabled = false;
      statusMsg.textContent = `✅ 截断音频 ${(samples.length / musicSampleRate).toFixed(1)}s`;
    } catch (e) { statusMsg.textContent = '❌ ' + e.message; }
    filterBtn.disabled = false;
  }, 50);
});

generateBtn.addEventListener('click', async () => {
  if (!musicSamples) return;
  const mode = sstvModes.find(m => m.vis === Number(modeSelect.value));
  if (!mode) return;
  generateBtn.disabled = true;
  statusMsg.textContent = '🎶 生成中...';
  setTimeout(async () => {
    try {
      const audio = await encodeSSTV(musicSamples, musicSampleRate, mode, { normalize: normalizeToggle.checked, carrier: carrierToggle.checked });
      lastBlob = createWavBlob(audio, musicSampleRate);
      audioPlayer.src = URL.createObjectURL(lastBlob);
      downloadBtn.disabled = false;
      statusMsg.textContent = `✅ ${(audio.length / 48000).toFixed(1)}s, ${(lastBlob.size / 1024 / 1024).toFixed(1)}MB`;
    } catch (e) { statusMsg.textContent = '❌ ' + e.message; }
    generateBtn.disabled = false;
  }, 50);
});

downloadBtn.addEventListener('click', () => {
  if (!lastBlob) return;
  const a = document.createElement('a'); a.download = 'sstv_music.wav'; a.href = URL.createObjectURL(lastBlob); a.click();
});
