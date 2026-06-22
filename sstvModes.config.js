const freq_colorBlack = 1500;
const freq_colorWhite = 2300;

const patterns = {
  leaderTone: {
    freq: 1900, duration: 300,
    displayStyle: { color: '#4488ff44' }
  },
  leaderBreak: {
    freq: 1200, duration: 10,
    displayStyle: { color: '#ff444444' }
  },

  visStart: {
    freq: 1200, duration: 30,
    displayStyle: { color: '#8844ff44' }
  },
  visStop: {
    freq: 1200, duration: 30,
    displayStyle: { color: '#8844ff44' }
  },

  visBit_0: {
    freq: 1300, duration: 30,
    displayStyle: { color: '#4488ff44' }
  },
  visBit_1: {
    freq: 1100, duration: 30,
    displayStyle: { color: '#4488ff44' }
  },

  sync: {
    displayStyle: { color: '#ff444444' }
  },

  color_Y: {
    displayStyle: { color: '#88888844' }
  },
  color_Cr: {
    displayStyle: { color: '#44ffff44' }
  },
  color_Cb: {
    displayStyle: { color: '#ffff4444' }
  },
  color_R: {
    displayStyle: { color: '#ff444444' }
  },
  color_G: {
    displayStyle: { color: '#44ff4444' }
  },
  color_B: {
    displayStyle: { color: '#4444ff44' }
  },
};

// 300ms       1900Hz         leader tone
// 10ms        1200Hz         leader break
// 300ms       1900Hz         leader tone
// 30ms        1200Hz         VIS start
// 30ms * 8    1300/1100Hz    VIS bit
// 30ms        1200Hz         VIS stop
const sequence_leaderVis = [
  { type: "match", label: "leaderTone", pattern: patterns.leaderTone },
  { type: "match", label: "leaderBreak", pattern: patterns.leaderBreak },
  { type: "match", label: "leaderTone", pattern: patterns.leaderTone },
  { type: "match", label: "visStart", pattern: patterns.visStart },
  { type: "visBit", }, { type: "visBit", }, { type: "visBit", }, { type: "visBit", },
  { type: "visBit", }, { type: "visBit", }, { type: "visBit", }, { type: "visBit", },
  { type: "match", label: "visStop", pattern: patterns.visStop },
];

const sstvModes = [
  // Robot Color (YCrCb-420: Y + alternating Cr/Cb per line)
  // {
  //   vis: 0b00000000, name: 'Robot 12 Color', system: 'Robot', time: 12000, lines: 120, cols: 160,
  //   syncDuration: 7, porchDuration: 3,
  //   sequence: [
  //     { pattern: 'Y', duration: 60 },
  //     { pattern: 'C', duration: 30 }
  //   ]
  // },
  // {
  //   vis: 0b00001001, name: 'Robot 24 Color', system: 'Robot', time: 24000, lines: 120, cols: 160,
  //   syncDuration: 12, porchDuration: 6,
  //   sequence: [
  //     { pattern: 'Y', duration: 90 },
  //     { pattern: 'C', duration: 45 }
  //   ]
  // },
  { // Robot 36 (YCrYCb)
    vis: 0b00010001, name: 'Robot 36 Color', system: 'Robot', time: 36000, lines: 240, cols: 320,
    syncDuration: 10.5, porchDuration: 4.5,
    sequence: [
      {
        type: "loop",
        sequence: [
          // even
          {
            type: "sync",
            pattern: { freq: 1200, duration: 9.0, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "sync",
            pattern: { freq: 1500, duration: 3.0, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "color",
            color: "Y", layout: ["newLine"], duration: 88
          },
          {
            type: "sync",
            pattern: { freq: 1500, duration: 4.5, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "sync",
            pattern: { freq: 1900, duration: 1.5, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "color",
            color: "Cr", layout: ["crossNextLine", "crossCol"], duration: 44
          },
          // odd
          {
            type: "sync",
            pattern: { freq: 1200, duration: 9.0, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "sync",
            pattern: { freq: 1500, duration: 3.0, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "color",
            color: "Y", layout: ["newLine"], duration: 88
          },
          {
            type: "sync",
            pattern: { freq: 2300, duration: 4.5, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "sync",
            pattern: { freq: 1900, duration: 1.5, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "color",
            color: "Cb", layout: ["crossPrevLine", "crossCol"], duration: 44
          },
        ]
      },
    ]
  },
  { // Robot 72 (YCrCb)
    vis: 0b00011000, name: 'Robot 72 Color', system: 'Robot', time: 72000, lines: 240, cols: 320,
    syncDuration: 12, porchDuration: 6,
    sequence: [
      {
        type: "loop",
        sequence: [
          {
            type: "sync",
            pattern: { freq: 1200, duration: 9, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "sync",
            pattern: { freq: 1500, duration: 3, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "color",
            color: "Y", layout: ["newLine"], duration: 138
          },
          {
            type: "sync",
            pattern: { freq: 1500, duration: 4.5, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "sync",
            pattern: { freq: 1900, duration: 1.5, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "color",
            color: "Cr", layout: ["crossNextLine"], duration: 69
          },
          {
            type: "sync",
            pattern: { freq: 1200, duration: 4.5, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "sync",
            pattern: { freq: 1500, duration: 1.5, displayStyle: patterns.sync.displayStyle }
          },
          {
            type: "color",
            color: "Cb", layout: ["crossNextLine"], duration: 69
          },
        ]
      }
    ]
  },
  // Robot B&W
  // {
  //   vis: 0b00000011, name: 'Robot B&W 8', system: 'Robot', time: 8000, lines: 160, cols: 120,
  //   syncDuration: 10,
  //   sequence: [{ pattern: 'Y', duration: 56 }]
  // },
  // {
  //   vis: 0b00001010, name: 'Robot B&W 12', system: 'Robot', time: 12000, lines: 320, cols: 240,
  //   syncDuration: 7,
  //   sequence: [{ pattern: 'Y', duration: 93 }]
  // },
  // {
  //   vis: 0b00010010, name: 'Robot B&W 24', system: 'Robot', time: 24000, lines: 320, cols: 240,
  //   syncDuration: 12,
  //   sequence: [{ pattern: 'Y', duration: 138 }]
  // },
  // {
  //   vis: 0b00011011, name: 'Robot B&W 36', system: 'Robot', time: 36000, lines: 320, cols: 240,
  //   syncDuration: 12,
  //   sequence: [{ pattern: 'Y', duration: 238 }]
  // },

  // Martin (GBR)
  {
    vis: 0b01011001, name: 'Martin 1', system: 'Martin', time: 114000, lines: 256, cols: 320,
    sequence: getMartinSequence(146.432),
  },
  {
    vis: 0b01010000, name: 'Martin 2', system: 'Martin', time: 58000, lines: 256, cols: 160,
    sequence: getMartinSequence(73.216),
  },
  {
    vis: 0b01001000, name: 'Martin 3', system: 'Martin', time: 57000, lines: 128, cols: 320,
    sequence: getMartinSequence(146.432),
  },
  {
    vis: 0b01000001, name: 'Martin 4', system: 'Martin', time: 29000, lines: 128, cols: 160,
    sequence: getMartinSequence(73.216),
  },

  // Scottie (GBR)
  {
    vis: 0b01111000, name: 'Scottie 1', system: 'Scottie', time: 110000, lines: 256, cols: 320,
    sequence: getScottieSequence(138.240),
  },
  {
    vis: 0b01110001, name: 'Scottie 2', system: 'Scottie', time: 71000, lines: 256, cols: 160,
    sequence: getScottieSequence(88.064),
  },
  {
    vis: 0b01101001, name: 'Scottie 3', system: 'Scottie', time: 55000, lines: 128, cols: 320,
    sequence: getScottieSequence(138.240),
  },
  {
    vis: 0b01100000, name: 'Scottie 4', system: 'Scottie', time: 36000, lines: 128, cols: 160,
    sequence: getScottieSequence(88.064),
  },
  {
    vis: 0b10011001, name: 'Scottie DX', system: 'Scottie', time: 269000, lines: 256, cols: 320,
    sequence: getScottieSequence(345.600),
  },

  // SC-1 (order=GBR, 即传输顺序 G→B→R)
  // {
  //   vis: 0b00100010, name: 'SC-1 8', system: 'SC-1', time: 8000, lines: 120, cols: 128,
  //   syncDuration: 6,
  //   sequence: [
  //     { pattern: 'G', duration: 55 },
  //     { pattern: 'B', duration: 55 },
  //     { pattern: 'R', duration: 55 }
  //   ]
  // },
  // {
  //   vis: 0b00101011, name: 'SC-1 16', system: 'SC-1', time: 16000, lines: 120, cols: 256,
  //   syncDuration: 6,
  //   sequence: [
  //     { pattern: 'G', duration: 115 },
  //     { pattern: 'B', duration: 115 },
  //     { pattern: 'R', duration: 115 }
  //   ]
  // },
  // {
  //   vis: 0b00110011, name: 'SC-1 24', system: 'SC-1', time: 24000, lines: 256, cols: 128,
  //   syncDuration: 6,
  //   sequence: [
  //     { pattern: 'G', duration: 115 },
  //     { pattern: 'B', duration: 115 },
  //     { pattern: 'R', duration: 115 }
  //   ]
  // },
  // {
  //   vis: 0b00111010, name: 'SC-1 32', system: 'SC-1', time: 32000, lines: 240, cols: 256,
  //   syncDuration: 6,
  //   sequence: [
  //     { pattern: 'G', duration: 175.4 },
  //     { pattern: 'B', duration: 175.4 },
  //     { pattern: 'R', duration: 175.4 }
  //   ]
  // },
  // {
  //   vis: 0b00100001, name: 'SC-1 24 RGB', system: 'SC-1', time: 24000, lines: 128, cols: 128,
  //   sequence: [
  //     { pattern: 'G', duration: 55 },
  //     { pattern: 'B', duration: 55 },
  //     { pattern: 'R', duration: 55 }
  //   ]
  // },
  // {
  //   vis: 0b00101000, name: 'SC-1 48 RGB', system: 'SC-1', time: 48000, lines: 128, cols: 256,
  //   sequence: [
  //     { pattern: 'G', duration: 115 },
  //     { pattern: 'B', duration: 115 },
  //     { pattern: 'R', duration: 115 }
  //   ]
  // },
  // {
  //   vis: 0b00110000, name: 'SC-1 48Q', system: 'SC-1', time: 48000, lines: 256, cols: 128,
  //   sequence: [
  //     { pattern: 'G', duration: 115 },
  //     { pattern: 'B', duration: 115 },
  //     { pattern: 'R', duration: 115 }
  //   ]
  // },
  // {
  //   vis: 0b00111001, name: 'SC-1 96', system: 'SC-1', time: 96000, lines: 256, cols: 256,
  //   sequence: [
  //     { pattern: 'G', duration: 108 },
  //     { pattern: 'B', duration: 108 },
  //     { pattern: 'R', duration: 108 }
  //   ]
  // },

  // Wraase SC2 (RGB)
  // {
  //   vis: 0b01100110, name: 'Wraase SC2-30', system: 'Wraase SC2', time: 30000, lines: 128, cols: 256,
  //   sequence: [
  //     { pattern: 'R', duration: 58 },
  //     { pattern: 'G', duration: 117 },
  //     { pattern: 'B', duration: 58 }
  //   ]
  // },
  // {
  //   vis: 0b01110111, name: 'Wraase SC2-60', system: 'Wraase SC2', time: 60000, lines: 256, cols: 320,
  //   sequence: [
  //     { pattern: 'R', duration: 58.5 },
  //     { pattern: 'G', duration: 117 },
  //     { pattern: 'B', duration: 58.5 }
  //   ]
  // },
  // {
  //   vis: 0b01111110, name: 'Wraase SC2-120', system: 'Wraase SC2', time: 120000, lines: 256, cols: 320,
  //   sequence: [
  //     { pattern: 'R', duration: 117 },
  //     { pattern: 'G', duration: 235 },
  //     { pattern: 'B', duration: 117 }
  //   ]
  // },
  {
    vis: 0b01101111, name: 'Wraase SC2-180', system: 'Wraase SC2', time: 180000, lines: 256, cols: 512,
    syncDuration: 5,
    sequence: getWraaseSC2Sequence(235.000),
  },

  // AVT
  // {
  //   vis: 0b10000001, name: 'AVT 24', system: 'AVT', time: 31000, lines: 128, cols: 128,
  //   sequence: [
  //     { pattern: 'R', duration: 78.125 },
  //     { pattern: 'G', duration: 78.125 },
  //     { pattern: 'B', duration: 78.125 }
  //   ]
  // },
  // {
  //   vis: 0b10001000, name: 'AVT 90', system: 'AVT', time: 98000, lines: 240, cols: 256,
  //   sequence: [
  //     { pattern: 'R', duration: 156.25 },
  //     { pattern: 'G', duration: 156.25 },
  //     { pattern: 'B', duration: 156.25 }
  //   ]
  // },
  // {
  //   vis: 0b10010000, name: 'AVT 94', system: 'AVT', time: 102000, lines: 200, cols: 320,
  //   sequence: [
  //     { pattern: 'R', duration: 156.25 },
  //     { pattern: 'G', duration: 156.25 },
  //     { pattern: 'B', duration: 156.25 }
  //   ]
  // },
  // {
  //   vis: 0b10011001, name: 'AVT 188 / DX', system: 'AVT', time: 196000, lines: 400, cols: 320,
  //   sequence: [
  //     { pattern: 'R', duration: 156.25 },
  //     { pattern: 'G', duration: 156.25 },
  //     { pattern: 'B', duration: 156.25 }
  //   ]
  // },
  // {
  //   vis: 0b10100000, name: 'AVT 125 BW', system: 'AVT', time: 133000, lines: 400, cols: 320,
  //   sequence: [{ pattern: 'Y', duration: 312.5 }]
  // },

  // PD (YCrCbY)
  {
    vis: 0b10111011, name: 'PD 50', system: 'PD', time: 49700, lines: 256, cols: 320,
    sequence: getPDSequence(91.520),
  },
  {
    vis: 0b11000110, name: 'PD 90', system: 'PD', time: 90000, lines: 256, cols: 320,
    sequence: getPDSequence(170.240),
  },
  {
    vis: 0b10111110, name: 'PD 120', system: 'PD', time: 126100, lines: 496, cols: 640,
    sequence: getPDSequence(121.600),
  },
  {
    vis: 0b11000101, name: 'PD 160', system: 'PD', time: 160900, lines: 400, cols: 512,
    sequence: getPDSequence(195.584),
  },
  {
    vis: 0b11000000, name: 'PD 180', system: 'PD', time: 187100, lines: 496, cols: 640,
    sequence: getPDSequence(183.040),
  },
  {
    vis: 0b11000011, name: 'PD 240', system: 'PD', time: 248000, lines: 496, cols: 640,
    sequence: getPDSequence(244.480),
  },
  {
    vis: 0b10111101, name: 'PD 290', system: 'PD', time: 288700, lines: 616, cols: 800,
    sequence: getPDSequence(228.800),
  },

  // Pasokon
  // {
  //   vis: 0b11100010, name: 'Pasokon P3', system: 'Pasokon', time: 203000, lines: 496, cols: 640,
  //   syncDuration: 5.208,
  //   sequence: [
  //     { pattern: 'R', duration: 133.333 },
  //     { pattern: 'G', duration: 133.333 },
  //     { pattern: 'B', duration: 133.333 }
  //   ]
  // },

  // 其他
  // {
  //   vis: 0b10101010, name: 'FAX480', system: 'FAX', time: 138000, lines: 480, cols: 512,
  //   syncDuration: 5.12,
  //   sequence: [{ pattern: 'Y', duration: 262.144 }]
  // },
  // {
  //   vis: 0b10110100, name: 'FAST FM', system: 'Kenwood', time: 13000, lines: 240, cols: 320,
  //   sequence: [{ pattern: 'Y', duration: 53.6 }]
  // },
  // {
  //   vis: 0b11001001, name: 'Proskan J120', system: 'Proskan', time: 120000, lines: 240, cols: 320,
  //   syncDuration: 4.862, porchDuration: 0.572,
  //   sequence: [
  //     { pattern: 'gap', duration: 0.572 },
  //     { pattern: 'R', duration: 146.432 },
  //     { pattern: 'gap', duration: 0.572 },
  //     { pattern: 'G', duration: 146.432 },
  //     { pattern: 'gap', duration: 0.572 },
  //     { pattern: 'B', duration: 146.432 }
  //   ]
  // },
  // {
  //   vis: 0b10100000, name: 'Scottie DX2', system: 'Scottie', time: 136000, lines: 256, cols: 320,
  //   syncDuration: 9,
  //   sequence: [
  //     { pattern: 'gap', duration: 1.5 },
  //     { pattern: 'G', duration: 176 },
  //     { pattern: 'gap', duration: 1.5 },
  //     { pattern: 'B', duration: 176 },
  //     { pattern: 'gap', duration: 1.5 },
  //     { pattern: 'R', duration: 176 }
  //   ]
  // },
];

function getScottieSequence(colorDuration) {
  return [
    {
      type: "sync",
      pattern: { freq: 1200, duration: 9, displayStyle: patterns.sync.displayStyle }
    },
    {
      type: "loop",
      sequence: [
        {
          type: "sync",
          pattern: { freq: 1500, duration: 1.5, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "color",
          color: "G", layout: ["newLine"], duration: colorDuration
        },
        {
          type: "sync",
          pattern: { freq: 1500, duration: 1.5, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "color",
          color: "B", duration: colorDuration
        },
        {
          type: "sync",
          pattern: { freq: 1200, duration: 9, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "sync",
          pattern: { freq: 1500, duration: 1.5, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "color",
          color: "R", duration: colorDuration
        },
      ]
    },
  ];
}

function getMartinSequence(colorDuration) {
  return [
    {
      type: "loop",
      sequence: [
        {
          type: "sync",
          pattern: { freq: 1200, duration: 4.862, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "sync",
          pattern: { freq: 1500, duration: 0.572, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "color",
          color: "G", layout: ["newLine"], duration: colorDuration
        },
        {
          type: "sync",
          pattern: { freq: 1500, duration: 0.572, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "color",
          color: "B", duration: colorDuration
        },
        {
          type: "sync",
          pattern: { freq: 1500, duration: 0.572, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "color",
          color: "R", duration: colorDuration
        },
        {
          type: "sync",
          pattern: { freq: 1500, duration: 0.572, displayStyle: patterns.sync.displayStyle }
        },
      ]
    },
  ];
}

function getWraaseSC2Sequence(colorDuration) {
  return [
    {
      type: "loop",
      sequence: [
        {
          type: "sync",
          pattern: { freq: 1200, duration: 5.5225, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "sync",
          pattern: { freq: 1500, duration: 0.500, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "color",
          color: "R", layout: ["newLine"], duration: colorDuration
        },
        {
          type: "color",
          color: "G", duration: colorDuration
        },
        {
          type: "color",
          color: "B", duration: colorDuration
        },
      ]
    },
  ];
}

function getPDSequence(colorDuration) {
  return [
    {
      type: "loop",
      sequence: [
        {
          type: "sync",
          pattern: { freq: 1200, duration: 20.000, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "sync",
          pattern: { freq: 1500, duration: 2.080, displayStyle: patterns.sync.displayStyle }
        },
        {
          type: "color",
          color: "Y", layout: ["newLine"], duration: colorDuration
        },
        {
          type: "color",
          color: "Cr", layout: ["crossNextLine"], duration: colorDuration
        },
        {
          type: "color",
          color: "Cb", layout: ["crossNextLine"], duration: colorDuration
        },
        {
          type: "color",
          color: "Y", layout: ["newLine"], duration: colorDuration
        },
      ]
    },
  ];
}

// vis -> mode list 映射（key 含校验位）
const visMap = new Map();
sstvModes.forEach(m => { if (!visMap.has(m.vis)) visMap.set(m.vis, []); visMap.get(m.vis).push(m); });

// 导出所有常量
export {
  freq_colorBlack,
  freq_colorWhite,
  patterns,
  sequence_leaderVis,
  sstvModes,
  visMap
};