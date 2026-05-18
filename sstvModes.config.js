// 300ms       1900Hz         leader tone
// 10ms        1200Hz         leader break
// 300ms       1900Hz         leader tone
// 30ms        1200Hz         VIS start
// 30ms * 8    1300/1100Hz    VIS bit
// 30ms        1200Hz         VIS stop

// SSTV 频率常量定义
const freq_leaderTone = 1900;

const freq_sync = 1200;

const freq_visBit_0 = 1300;
const freq_visBit_1 = 1100;

const freq_colorBlack = 1500;
const freq_colorWhite = 2300;

// 各 pattern 标称时长 (ms)
const duration_leaderTone = 300;
const duration_leaderBreak = 10;
const duration_visBit = 30; // visStart, visBit, visStop

// pattern 匹配规则（sync 从 mode.syncMs 动态生成，不在此处写死）
const patternMatchRules = {
  leaderTone: {
    freqRange: [freq_leaderTone / 1.02, freq_leaderTone * 1.02],
    durationRange: [duration_leaderTone / 1.01, duration_leaderTone, duration_leaderTone],
    matchRatio: 0.9
  },
  leaderBreak: {
    freqRange: [freq_sync / 1.02, freq_sync * 1.02],
    durationRange: [duration_leaderBreak / 1.01, duration_leaderBreak, duration_leaderBreak * 1.01],
    matchRatio: 0.9
  },

  visStart: {
    freqRange: [freq_sync / 1.02, freq_sync * 1.02],
    durationRange: [duration_visBit / 1.01, duration_visBit, duration_visBit * 1.01],
    matchRatio: 0.9
  },
  visStop: {
    freqRange: [freq_sync / 1.02, freq_sync * 1.02],
    durationRange: [duration_visBit / 1.01, duration_visBit, duration_visBit * 1.01],
    matchRatio: 0.9
  },

  visBit_0: {
    freqRange: [freq_visBit_0 / 1.02, freq_visBit_0 * 1.02],
    durationRange: [duration_visBit / 1.01, duration_visBit, duration_visBit * 1.01],
    matchRatio: 0.9
  },
  visBit_1: {
    freqRange: [freq_visBit_1 / 1.02, freq_visBit_1 * 1.02],
    durationRange: [duration_visBit / 1.01, duration_visBit, duration_visBit * 1.01],
    matchRatio: 0.9
  },
};

function getPatternMatchRule_sync(syncMs) {
  return {
    freqRange: [freq_sync / 1.02, freq_sync * 1.02],
    durationRange: [syncMs / 1.01, syncMs, syncMs * 1.01],
    matchRatio: 0.9
  };
}

// 叠画标记样式（颜色固定、高度固定，宽度由实际数据决定）
const patternStyles = {
  leaderTone: { color: '#4488ff44', range: patternMatchRules.leaderTone.freqRange },
  leaderBreak: { color: '#ff444444', range: patternMatchRules.leaderBreak.freqRange },

  visStart: { color: '#8844ff44', range: patternMatchRules.visStart.freqRange },
  visStop: { color: '#8844ff44', range: patternMatchRules.visStop.freqRange },
  visBit_0: { color: '#4488ff44', range: patternMatchRules.visBit_0.freqRange },
  visBit_1: { color: '#4488ff44', range: patternMatchRules.visBit_1.freqRange },

  sync: { color: '#ff444444', range: [freq_sync / 1.02, freq_sync * 1.02] },

  color: { color: '#88888844', range: [freq_colorBlack, freq_colorWhite] },
  comp_Y: { color: '#88888844', range: [freq_colorBlack, freq_colorWhite] },
  comp_Y1: { color: '#88888844', range: [freq_colorBlack, freq_colorWhite] },
  comp_Y2: { color: '#88888844', range: [freq_colorBlack, freq_colorWhite] },
  comp_Cr: { color: '#44ffff44', range: [freq_colorBlack, freq_colorWhite] },
  comp_Cb: { color: '#ffff4444', range: [freq_colorBlack, freq_colorWhite] },
  comp_R: { color: '#ff444444', range: [freq_colorBlack, freq_colorWhite] },
  comp_G: { color: '#44ff4444', range: [freq_colorBlack, freq_colorWhite] },
  comp_B: { color: '#4444ff44', range: [freq_colorBlack, freq_colorWhite] },

  default: { color: '#88888844', range: [1000, 2500] }
};

//   syncMs      - 行同步脉冲长度 (1200Hz)
//   porchMs     - 行同步后间隙 (1500Hz)
//   compMs[]    - 各颜色分量时长, 顺序取决于 colorOrder
//   gapMs       - 分量之间间隙 (1500Hz)
//   format      - 色彩格式
//   visLines    - 有效图像行数 (去除 header)
//   headerLines - 灰度条/header 行数
const sstvModes = [
  // Robot Color
  {
    vis: 0b00000000, name: 'Robot 12 Color', system: 'Robot', time: 12, lines: 120, cols: 160, format: 'YCrCb-420',
    syncMs: 7, porchMs: 3, compMs: [60, 30], gapMs: 0, visLines: 112, headerLines: 8
  },
  {
    vis: 0b00001001, name: 'Robot 24 Color', system: 'Robot', time: 24, lines: 120, cols: 160, format: 'YCrCb-420',
    syncMs: 12, porchMs: 6, compMs: [90, 45], gapMs: 0, visLines: 112, headerLines: 8
  },
  {
    vis: 0b00010001, name: 'Robot 36 Color', system: 'Robot', time: 36, lines: 240, cols: 320, format: 'YCrCb-420',
    syncMs: 10.5, porchMs: 4.5, compMs: [90, 45], gapMs: 1.5, visLines: 224, headerLines: 16, robotYC: true
  },
  {
    vis: 0b00011000, name: 'Robot 72 Color', system: 'Robot', time: 72, lines: 240, cols: 320, format: 'YCrCb-422',
    syncMs: 12, porchMs: 6, compMs: [138, 69, 69], gapMs: 1.5, visLines: 224, headerLines: 16, robotYC: true
  },
  // Robot B&W
  {
    vis: 0b00000011, name: 'Robot B&W 8', system: 'Robot', time: 8, lines: 160, cols: 120, format: 'BW',
    syncMs: 10, porchMs: 0, compMs: [56], gapMs: 0, visLines: 144, headerLines: 16
  },
  {
    vis: 0b00001010, name: 'Robot B&W 12', system: 'Robot', time: 12, lines: 320, cols: 240, format: 'BW',
    syncMs: 7, porchMs: 0, compMs: [93], gapMs: 0, visLines: 304, headerLines: 16
  },
  {
    vis: 0b00010010, name: 'Robot B&W 24', system: 'Robot', time: 24, lines: 320, cols: 240, format: 'BW',
    syncMs: 12, porchMs: 0, compMs: [138], gapMs: 0, visLines: 304, headerLines: 16
  },
  {
    vis: 0b00011011, name: 'Robot B&W 36', system: 'Robot', time: 36, lines: 320, cols: 240, format: 'BW',
    syncMs: 12, porchMs: 0, compMs: [238], gapMs: 0, visLines: 304, headerLines: 16
  },

  // Martin
  {
    vis: 0b01011001, name: 'Martin M1', system: 'Martin', time: 114, lines: 256, cols: 320, format: 'RGB',
    syncMs: 4.862, porchMs: 0.572, compMs: [146.432, 146.432, 146.432], gapMs: 0.572, visLines: 240, headerLines: 16, order: 'GBR'
  },
  {
    vis: 0b01010000, name: 'Martin M2', system: 'Martin', time: 58, lines: 256, cols: 160, format: 'RGB',
    syncMs: 4.862, porchMs: 0.572, compMs: [73.216, 73.216, 73.216], gapMs: 0.572, visLines: 240, headerLines: 16, order: 'GBR'
  },
  {
    vis: 0b01001000, name: 'Martin M3', system: 'Martin', time: 57, lines: 128, cols: 320, format: 'RGB',
    syncMs: 4.862, porchMs: 0.572, compMs: [146.432, 146.432, 146.432], gapMs: 0.572, visLines: 112, headerLines: 16, order: 'GBR'
  },
  {
    vis: 0b01000001, name: 'Martin M4', system: 'Martin', time: 29, lines: 128, cols: 160, format: 'RGB',
    syncMs: 4.862, porchMs: 0.572, compMs: [73.216, 73.216, 73.216], gapMs: 0.572, visLines: 112, headerLines: 16, order: 'GBR'
  },

  // Scottie
  {
    vis: 0b01111000, name: 'Scottie S1', system: 'Scottie', time: 110, lines: 256, cols: 320, format: 'RGB-scottie',
    syncMs: 9, compMs: [138.240, 138.240, 138.240], gapMs: 1.5, visLines: 240, headerLines: 16, order: 'GBR'
  },
  {
    vis: 0b01110001, name: 'Scottie S2', system: 'Scottie', time: 71, lines: 256, cols: 160, format: 'RGB-scottie',
    syncMs: 9, compMs: [88.064, 88.064, 88.064], gapMs: 1.5, visLines: 240, headerLines: 16, order: 'GBR'
  },
  {
    vis: 0b01101001, name: 'Scottie S3', system: 'Scottie', time: 55, lines: 128, cols: 320, format: 'RGB-scottie',
    syncMs: 9, compMs: [138.240, 138.240, 138.240], gapMs: 1.5, visLines: 112, headerLines: 16, order: 'GBR'
  },
  {
    vis: 0b01100000, name: 'Scottie S4', system: 'Scottie', time: 36, lines: 128, cols: 160, format: 'RGB-scottie',
    syncMs: 9, compMs: [88.064, 88.064, 88.064], gapMs: 1.5, visLines: 112, headerLines: 16, order: 'GBR'
  },
  {
    vis: 0b10011001, name: 'Scottie DX', system: 'Scottie', time: 269, lines: 256, cols: 320, format: 'RGB-scottie',
    syncMs: 9, compMs: [345.600, 345.600, 345.600], gapMs: 1.5, visLines: 240, headerLines: 16, order: 'GBR'
  },

  // SC-1
  {
    vis: 0b00100010, name: 'SC-1 8', system: 'SC-1', time: 8, lines: 120, cols: 128, format: 'RGB-sc1', syncMs: 6, compMs: [55, 55, 55], gapMs: 0, visLines: 120, headerLines: 0, order: 'GBR'
  },
  {
    vis: 0b00101011, name: 'SC-1 16', system: 'SC-1', time: 16, lines: 120, cols: 256, format: 'RGB-sc1', syncMs: 6, compMs: [115, 115, 115], gapMs: 0, visLines: 120, headerLines: 0, order: 'GBR'
  },
  {
    vis: 0b00110011, name: 'SC-1 24', system: 'SC-1', time: 24, lines: 256, cols: 128, format: 'RGB-sc1', syncMs: 6, compMs: [115, 115, 115], gapMs: 0, visLines: 256, headerLines: 0, order: 'GBR'
  },
  {
    vis: 0b00111010, name: 'SC-1 32', system: 'SC-1', time: 32, lines: 240, cols: 256, format: 'RGB-sc1', syncMs: 6, compMs: [175.4, 175.4, 175.4], gapMs: 0, visLines: 240, headerLines: 0, order: 'GBR'
  },
  {
    vis: 0b00100001, name: 'SC-1 24 RGB', system: 'SC-1', time: 24, lines: 128, cols: 128, format: 'RGB-sc1', syncMs: 5, compMs: [55, 55, 55], gapMs: 0, visLines: 128, headerLines: 0, order: 'GBR'
  },
  {
    vis: 0b00101000, name: 'SC-1 48 RGB', system: 'SC-1', time: 48, lines: 128, cols: 256, format: 'RGB-sc1', syncMs: 5, compMs: [115, 115, 115], gapMs: 0, visLines: 128, headerLines: 0, order: 'GBR'
  },
  {
    vis: 0b00110000, name: 'SC-1 48Q', system: 'SC-1', time: 48, lines: 256, cols: 128, format: 'RGB-sc1', syncMs: 5, compMs: [115, 115, 115], gapMs: 0, visLines: 256, headerLines: 0, order: 'GBR'
  },
  {
    vis: 0b00111001, name: 'SC-1 96', system: 'SC-1', time: 96, lines: 256, cols: 256, format: 'RGB-sc1', syncMs: 5, compMs: [108, 108, 108], gapMs: 0, visLines: 256, headerLines: 0, order: 'GBR'
  },

  // SC-2
  {
    vis: 0b01100110, name: 'SC-2 30', system: 'SC-2', time: 30, lines: 128, cols: 256, format: 'RGB', syncMs: 5, compMs: [58, 117, 58], gapMs: 0, porchMs: 0, visLines: 128, headerLines: 0, order: 'RGB'
  },
  {
    vis: 0b01110111, name: 'SC-2 60', system: 'SC-2', time: 60, lines: 256, cols: 320, format: 'RGB', syncMs: 5, compMs: [58.5, 117, 58.5], gapMs: 0, porchMs: 0, visLines: 256, headerLines: 0, order: 'RGB'
  },
  {
    vis: 0b01111110, name: 'SC-2 120', system: 'SC-2', time: 120, lines: 256, cols: 320, format: 'RGB', syncMs: 5, compMs: [117, 235, 117], gapMs: 0, porchMs: 0, visLines: 256, headerLines: 0, order: 'RGB'
  },
  {
    vis: 0b01101111, name: 'SC-2 180', system: 'SC-2', time: 180, lines: 256, cols: 512, format: 'RGB', syncMs: 5, compMs: [235, 235, 235], gapMs: 0, porchMs: 0, visLines: 256, headerLines: 0, order: 'RGB'
  },

  // AVT
  {
    vis: 0b10000001, name: 'AVT 24', system: 'AVT', time: 31, lines: 128, cols: 128, format: 'RGB', syncMs: 0, compMs: [78.125, 78.125, 78.125], gapMs: 0, porchMs: 0, visLines: 128, headerLines: 0, order: 'RGB', noLineSync: true
  },
  {
    vis: 0b10001000, name: 'AVT 90', system: 'AVT', time: 98, lines: 240, cols: 256, format: 'RGB', syncMs: 0, compMs: [156.25, 156.25, 156.25], gapMs: 0, porchMs: 0, visLines: 240, headerLines: 0, order: 'RGB', noLineSync: true
  },
  {
    vis: 0b10010000, name: 'AVT 94', system: 'AVT', time: 102, lines: 200, cols: 320, format: 'RGB', syncMs: 0, compMs: [156.25, 156.25, 156.25], gapMs: 0, porchMs: 0, visLines: 200, headerLines: 0, order: 'RGB', noLineSync: true
  },
  {
    vis: 0b10011001, name: 'AVT 188 / DX', system: 'AVT', time: 196, lines: 400, cols: 320, format: 'RGB', syncMs: 0, compMs: [156.25, 156.25, 156.25], gapMs: 0, porchMs: 0, visLines: 400, headerLines: 0, order: 'RGB', noLineSync: true
  },
  {
    vis: 0b10100000, name: 'AVT 125 BW', system: 'AVT', time: 133, lines: 400, cols: 320, format: 'BW', syncMs: 0, compMs: [312.5], gapMs: 0, porchMs: 0, visLines: 400, headerLines: 0, noLineSync: true
  },

  // PD
  {
    vis: 0b10111011, name: 'PD 50', system: 'PD', time: 50, lines: 256, cols: 320, format: 'YCrCb-PD',
    syncMs: 20, compMs: [91.520, 91.520, 91.520], gapMs: 0, porchMs: 0, visLines: 240, headerLines: 16
  },
  {
    vis: 0b11000110, name: 'PD 90', system: 'PD', time: 90, lines: 256, cols: 320, format: 'YCrCb-PD',
    syncMs: 20, compMs: [170.240, 170.240, 170.240], gapMs: 0, porchMs: 0, visLines: 240, headerLines: 16
  },
  {
    vis: 0b10111110, name: 'PD 120', system: 'PD', time: 126, lines: 496, cols: 640, format: 'YCrCb-PD',
    syncMs: 20, compMs: [121.600, 121.600, 121.600], gapMs: 0, porchMs: 0, visLines: 480, headerLines: 16
  },
  {
    vis: 0b11000000, name: 'PD 180', system: 'PD', time: 187, lines: 496, cols: 640, format: 'YCrCb-PD',
    syncMs: 20, compMs: [183.040, 183.040, 183.040], gapMs: 0, porchMs: 0, visLines: 480, headerLines: 16
  },

  // Pasokon
  {
    vis: 0b11100010, name: 'Pasokon P3', system: 'Pasokon', time: 203, lines: 496, cols: 640, format: 'RGB', syncMs: 5.208, compMs: [133.333, 133.333, 133.333], gapMs: 0, porchMs: 0, visLines: 480, headerLines: 16, order: 'RGB'
  },

  // 其他
  {
    vis: 0b10101010, name: 'FAX480', system: 'FAX', time: 138, lines: 480, cols: 512, format: 'BW', syncMs: 5.12, compMs: [262.144], gapMs: 0, porchMs: 0, visLines: 480, headerLines: 0
  },
  {
    vis: 0b10110100, name: 'FAST FM', system: 'Kenwood', time: 13, lines: 240, cols: 320, format: 'YCrCb-420', syncMs: 0, compMs: [53.6], gapMs: 0, porchMs: 0, visLines: 240, headerLines: 0
  },
  {
    vis: 0b11001001, name: 'Proskan J120', system: 'Proskan', time: 120, lines: 240, cols: 320, format: 'RGB', syncMs: 4.862, compMs: [146.432, 146.432, 146.432], gapMs: 0.572, porchMs: 0.572, visLines: 240, headerLines: 0, order: 'RGB'
  },
  {
    vis: 0b10100000, name: 'Scottie DX2', system: 'Scottie', time: 136, lines: 256, cols: 320, format: 'RGB-scottie', syncMs: 9, compMs: [176, 176, 176], gapMs: 1.5, visLines: 240, headerLines: 16, order: 'GBR'
  },
];

// vis -> mode list 映射
const visMap = new Map();
sstvModes.forEach(m => { if (!visMap.has(m.vis)) visMap.set(m.vis, []); visMap.get(m.vis).push(m); });

// 导出所有常量
export {
  freq_sync,
  freq_colorBlack,
  freq_colorWhite,
  freq_leaderTone,
  freq_visBit_0,
  freq_visBit_1,
  duration_leaderTone,
  duration_leaderBreak,
  duration_visBit,
  patternStyles,
  patternMatchRules,
  getPatternMatchRule_sync,
  sstvModes,
  visMap
};