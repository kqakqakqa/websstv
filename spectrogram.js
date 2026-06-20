const FFT_SIZES = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192];
const HOP_RATIO = 0.25;

function hann(n, N) {
  return 0.5 * (1 - Math.cos(2 * Math.PI * n / (N - 1)));
}

function fft(re, im) {
  const N = re.length;
  let j = 0;
  for (let i = 1; i < N; i++) {
    let bit = N >> 1;
    while (j & bit) { j ^= bit; bit >>= 1; }
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const angle = -2 * Math.PI / len;
    const wRe = Math.cos(angle), wIm = Math.sin(angle);
    for (let i = 0; i < N; i += len) {
      let curRe = 1, curIm = 0;
      for (let k = 0; k < half; k++) {
        const tRe = curRe * re[i + k + half] - curIm * im[i + k + half];
        const tIm = curRe * im[i + k + half] + curIm * re[i + k + half];
        re[i + k + half] = re[i + k] - tRe;
        im[i + k + half] = im[i + k] - tIm;
        re[i + k] += tRe;
        im[i + k] += tIm;
        const newCurRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = newCurRe;
      }
    }
  }
}

function computeSpectrogram(samples, sr, minF, maxF, fftSize, hopSize) {
  const window = new Float64Array(fftSize);
  for (let i = 0; i < fftSize; i++) window[i] = hann(i, fftSize);

  const cols = [];
  const binHz = sr / fftSize;
  const minBin = Math.max(0, Math.floor(minF / binHz));
  const maxBin = Math.min(fftSize / 2 - 1, Math.ceil(maxF / binHz));

  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);

  for (let start = 0; start + fftSize <= samples.length; start += hopSize) {
    for (let i = 0; i < fftSize; i++) {
      re[i] = samples[start + i] * window[i];
      im[i] = 0;
    }
    fft(re, im);

    const mag = new Float64Array(maxBin - minBin + 1);
    for (let k = minBin; k <= maxBin; k++) {
      mag[k - minBin] = re[k] * re[k] + im[k] * im[k];
    }

    const timeMs = (start + fftSize / 2) / sr * 1000;
    cols.push({ timeMs, mag });
  }

  return { cols, binHz, minBin, maxBin, fftSize, hopSize };
}

function energyToColor(e) {
  const t = Math.max(0, Math.min(1, e));
  let r, g, b;
  if (t < 0.01) {
    r = 0; g = 0; b = 0;
  } else if (t < 0.25) {
    const s = t / 0.25;
    r = 0; g = Math.round(s * 100); b = Math.round(s * 200);
  } else if (t < 0.5) {
    const s = (t - 0.25) / 0.25;
    r = 0; g = Math.round(100 + s * 155); b = Math.round(200 - s * 200);
  } else if (t < 0.75) {
    const s = (t - 0.5) / 0.25;
    r = Math.round(s * 255); g = 255; b = 0;
  } else {
    const s = (t - 0.75) / 0.25;
    r = 255; g = Math.round(255 - s * 255); b = 0;
  }
  return `rgb(${r},${g},${b})`;
}

export { computeSpectrogram, energyToColor, FFT_SIZES, HOP_RATIO };
