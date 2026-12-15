import type { VfxId } from '@dhgc/shared/desktop'
import type { VfxTrack } from './types'

// Timelines transcribed verbatim from vfx-sandbox d8bdd6e; metadata lives in @dhgc/shared.
export const VFX_TRACKS: Readonly<Record<VfxId, readonly VfxTrack[]>> = {
  "fireball": [
    [
      "Bolt",
      0,
      365,
      "start:end",
      {
        "element": "fire",
        "orb": 36
      }
    ],
    [
      "Impact",
      365
    ],
    [
      "Shockwave",
      365,
      350,
      "end",
      {
        "burst": true
      }
    ],
    [
      "Shards",
      365,
      490,
      "end",
      {
        "n": 20
      }
    ]
  ],
  "wave": [
    [
      "Shockwave",
      0,
      80,
      "end",
      {
        "charge": true
      }
    ],
    [
      "Impact",
      80
    ],
    [
      "Shockwave",
      80,
      390,
      "end",
      {
        "spikes": 36
      }
    ],
    [
      "Shockwave",
      139,
      390,
      "end",
      {
        "thin": true
      }
    ],
    [
      "Shockwave",
      206,
      390,
      "end",
      {
        "thin": true
      }
    ]
  ],
  "arrow": [
    [
      "Bolt",
      0,
      330,
      "start:end",
      {
        "element": "fire"
      }
    ],
    [
      "Impact",
      330
    ],
    [
      "Shards",
      330,
      370,
      "end",
      {
        "element": "fire"
      }
    ]
  ],
  "ice": [
    [
      "Bolt",
      0,
      355,
      "start:end",
      {
        "element": "ice"
      }
    ],
    [
      "Impact",
      355
    ],
    [
      "Shards",
      355,
      450,
      "end",
      {
        "element": "ice"
      }
    ]
  ],
  "chain": [
    [
      "Beam",
      0,
      360,
      "start:end"
    ],
    [
      "Impact",
      80
    ],
    [
      "Beam",
      100,
      340,
      "end:B"
    ],
    [
      "Impact",
      180
    ],
    [
      "Beam",
      200,
      320,
      "B:A"
    ],
    [
      "Impact",
      280
    ]
  ],
  "slash": [
    [
      "Slash",
      0,
      300,
      "end",
      {
        "angle": -0.77
      }
    ],
    [
      "Impact",
      80
    ]
  ],
  "claw": [
    [
      "Slash",
      0,
      302,
      "end",
      {
        "angle": -0.77
      }
    ],
    [
      "Impact",
      80
    ],
    [
      "Slash",
      95,
      265,
      "end",
      {
        "angle": 0.77
      }
    ]
  ],
  "shield": [
    [
      "Dome",
      0,
      4000,
      "self"
    ]
  ],
  "heal": [
    [
      "Shockwave",
      0,
      80,
      "self",
      {
        "charge": true
      }
    ],
    [
      "Impact",
      80
    ],
    [
      "Shockwave",
      80,
      510,
      "self",
      {
        "heal": true
      }
    ],
    [
      "Shards",
      100,
      620,
      "self",
      {
        "cross": true,
        "n": 8
      }
    ]
  ],
  "fog": [
    [
      "Shockwave",
      0,
      4000,
      "end",
      {
        "cloud": true
      }
    ]
  ],
  "cone": [
    [
      "Cone",
      0,
      510,
      "start:end",
      {
        "arc": 0.94,
        "n": 7
      }
    ],
    [
      "Impact",
      80
    ]
  ],
  "pillar": [
    [
      "Shockwave",
      0,
      80,
      "end",
      {
        "charge": true
      }
    ],
    [
      "Impact",
      80
    ],
    [
      "Column",
      80,
      490,
      "end",
      {
        "height": 4,
        "rise": true,
        "flames": true
      }
    ],
    [
      "Shards",
      80,
      440,
      "end",
      {
        "element": "fire"
      }
    ]
  ],
  "ground": [
    [
      "GroundPatch",
      0,
      2600,
      "end",
      {}
    ]
  ],
  "rain": [
    [
      "Column",
      0,
      800,
      "end",
      {
        "height": 5,
        "n": 6,
        "delay": 0.1,
        "spacing": 0.96,
        "ice": true
      }
    ],
    [
      "Impact",
      152
    ]
  ],
  "freeze": [
    [
      "Assemble",
      0,
      2400,
      "self",
      {
        "glass": true,
        "hull": [
          -49,
          -32,
          -21,
          -56,
          30,
          -50,
          50,
          -25,
          44,
          34,
          17,
          50,
          -36,
          43,
          -53,
          9
        ],
        "faces": [
          [
            "light",
            [
              -49,
              -32,
              -21,
              -56,
              30,
              -50,
              19,
              -36,
              -28,
              -29
            ]
          ],
          [
            "main",
            [
              30,
              -50,
              50,
              -25,
              44,
              34,
              31,
              22,
              30,
              -17,
              19,
              -36
            ]
          ],
          [
            "dark",
            [
              31,
              22,
              44,
              34,
              17,
              50,
              -36,
              43,
              -27,
              29,
              15,
              31
            ]
          ],
          [
            "main",
            [
              -53,
              9,
              -49,
              -32,
              -30,
              -28,
              -27,
              29,
              -36,
              43
            ]
          ],
          [
            "paper",
            [
              -44,
              -31,
              -20,
              -51,
              14,
              -47,
              -20,
              -43
            ]
          ],
          [
            "paper",
            [
              -41,
              -26,
              -34,
              -25,
              -32,
              17,
              -37,
              10
            ]
          ],
          [
            "paper",
            [
              9,
              -35,
              19,
              -36,
              -11,
              -6,
              -15,
              -6
            ]
          ],
          [
            "paper",
            [
              33,
              4,
              39,
              -27,
              42,
              -20
            ]
          ],
          [
            "paper",
            [
              -27,
              29,
              15,
              31,
              26,
              26,
              14,
              36
            ]
          ]
        ],
        "cracks": [
          [
            0,
            [
              -22,
              -54,
              -12,
              -37,
              -17,
              -29,
              -8,
              -19
            ]
          ],
          [
            0,
            [
              43,
              32,
              23,
              20,
              26,
              14,
              16,
              10
            ]
          ],
          [
            820,
            [
              -49,
              19,
              -30,
              9,
              -27,
              -1,
              -18,
              1
            ]
          ],
          [
            1580,
            [
              46,
              -30,
              28,
              -24,
              24,
              -13,
              17,
              -14
            ]
          ]
        ]
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "r": 0,
        "x": -25,
        "y": 44,
        "shape": "icicle",
        "tilt": -0.43,
        "size": 0.94,
        "ink": "main"
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "r": 0,
        "x": -6,
        "y": 44,
        "shape": "icicle",
        "tilt": 0,
        "size": 0.69,
        "ink": "light"
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "r": 0,
        "x": 13,
        "y": 44,
        "shape": "icicle",
        "tilt": 0.43,
        "size": 0.69,
        "ink": "main"
      }
    ]
  ],
  "strike": [
    [
      "Shockwave",
      0,
      80,
      "end",
      {
        "charge": true
      }
    ],
    [
      "Impact",
      80,
      80
    ],
    [
      "GroundPatch",
      80,
      460,
      "end",
      {
        "rays": 15
      }
    ],
    [
      "Badge",
      80,
      135,
      "end",
      {
        "n": 2
      }
    ],
    [
      "Column",
      80,
      270,
      "end",
      {
        "height": 14,
        "bolt": 2.2
      }
    ]
  ],
  "arcs": [
    [
      "Badge",
      0,
      2200,
      "self",
      {
        "n": 4
      }
    ]
  ],
  "combo": [
    [
      "Slash",
      0,
      400,
      "end",
      {
        "angle": -1.07,
        "spark": 0.26
      }
    ],
    [
      "Impact",
      76,
      40
    ],
    [
      "Slash",
      95,
      326,
      "end",
      {
        "angle": 0.48,
        "spark": 0.26
      }
    ],
    [
      "Impact",
      176,
      40
    ],
    [
      "Slash",
      190,
      286,
      "end",
      {
        "angle": 0.04,
        "spark": 0.26
      }
    ],
    [
      "Impact",
      270
    ]
  ],
  "sweep": [
    [
      "Cone",
      0,
      430,
      "end",
      {
        "arc": 3.14159,
        "edge": true,
        "angle": -1.57
      }
    ],
    [
      "Impact",
      80
    ]
  ],
  "dash": [
    [
      "Afterimage",
      0,
      360,
      "start:end",
      {
        "width": 0.33,
        "path": [
          -1,
          -1,
          1,
          -1,
          1,
          1,
          -1,
          1
        ]
      }
    ],
    [
      "Impact",
      245
    ],
    [
      "GroundPatch",
      245,
      235,
      "end",
      {
        "rays": 9,
        "reach": 0.86,
        "weight": 1.55
      }
    ]
  ],
  "hammer": [
    [
      "Shockwave",
      0,
      80,
      "end",
      {
        "charge": true
      }
    ],
    [
      "Impact",
      80,
      80
    ],
    [
      "GroundPatch",
      80,
      365,
      "end",
      {
        "rays": 13,
        "reach": 1.4
      }
    ],
    [
      "Shards",
      80,
      420,
      "end",
      {
        "n": 9,
        "blocks": true
      }
    ]
  ],
  "bite": [
    [
      "Assemble",
      0,
      320,
      "end",
      {
        "n": 6,
        "rows": true
      }
    ],
    [
      "Impact",
      87,
      70
    ]
  ],
  "beam": [
    [
      "Column",
      0,
      640,
      "end",
      {
        "height": 6,
        "path": [
          -0.5,
          0,
          -0.5,
          -9,
          0.5,
          -9,
          0.5,
          0
        ],
        "inlay": [
          -0.19,
          0,
          -0.19,
          -9,
          0.19,
          -9,
          0.19,
          0
        ],
        "stripes": true
      }
    ],
    [
      "Impact",
      244
    ],
    [
      "Shards",
      212,
      520,
      "end",
      {
        "n": 12,
        "cross": true,
        "lift": 2.35
      }
    ],
    [
      "Shockwave",
      245,
      420,
      "end",
      {
        "thin": true
      }
    ]
  ],
  "judge": [
    [
      "Column",
      0,
      620,
      "end",
      {
        "height": 6,
        "path": [
          0,
          0,
          -0.49,
          -1.16,
          -0.41,
          -3.65,
          -1.62,
          -3.52,
          -1.91,
          -3.87,
          -0.34,
          -4.26,
          -0.22,
          -5.19,
          -0.39,
          -5.44,
          0,
          -6,
          0.39,
          -5.44,
          0.22,
          -5.19,
          0.34,
          -4.26,
          1.91,
          -3.87,
          1.62,
          -3.52,
          0.41,
          -3.65,
          0.49,
          -1.16
        ],
        "inlay": [
          0,
          -0.23,
          -0.3,
          -1.2,
          -0.18,
          -3.83,
          -1.53,
          -3.88,
          -0.12,
          -4.05,
          0,
          -5.48,
          0.12,
          -4.05,
          1.53,
          -3.88,
          0.18,
          -3.83,
          0.3,
          -1.2
        ]
      }
    ],
    [
      "Impact",
      236,
      80
    ],
    [
      "GroundPatch",
      236,
      380,
      "end",
      {
        "rays": 16
      }
    ],
    [
      "Shards",
      236,
      410,
      "end",
      {
        "n": 12
      }
    ]
  ],
  "dart": [
    [
      "Afterimage",
      0,
      460,
      "start:end",
      {
        "width": 0.55,
        "negative": true,
        "path": [
          0,
          0,
          -3,
          -0.84,
          -2.5,
          -0.41,
          -5,
          -0.3,
          -3,
          0.17,
          -4,
          0.72,
          -2.41,
          0.49,
          -3,
          0.99
        ]
      }
    ],
    [
      "Impact",
      313,
      60,
      "invert"
    ],
    [
      "GroundPatch",
      313,
      235,
      "end",
      {
        "rays": 8
      }
    ]
  ],
  "rift": [
    [
      "GroundPatch",
      0,
      3000,
      "end",
      {
        "tear": true
      }
    ]
  ],
  "missiles": [
    [
      "Parabola",
      0,
      375,
      "start:end",
      {
        "shape": "rune",
        "size": 1.3,
        "n": 3,
        "fan": 110,
        "tail": 6,
        "spin": 1
      }
    ],
    [
      "Impact",
      375,
      60
    ],
    [
      "Field",
      375,
      220,
      "end",
      {
        "n": 9,
        "r": 75,
        "out": true,
        "fade": true
      }
    ]
  ],
  "polyburst": [
    [
      "Impact",
      80,
      60
    ],
    [
      "Ribbon",
      80,
      450,
      "end",
      {
        "n": 3,
        "arc": 1.83,
        "expand": true,
        "width": 24,
        "fade": true
      }
    ],
    [
      "Field",
      80,
      450,
      "end",
      {
        "shape": "hex",
        "r": 0,
        "size": 3.6,
        "spin": 0.5,
        "dots": true,
        "fade": true
      }
    ],
    [
      "Field",
      80,
      450,
      "end",
      {
        "shape": "shard",
        "n": 11,
        "r": 110,
        "out": true,
        "spin": 1,
        "varied": true,
        "fade": true
      }
    ]
  ],
  "blink": [
    [
      "Field",
      0,
      350,
      "start",
      {
        "shape": "box",
        "n": 11,
        "r": 75,
        "out": true,
        "fade": true,
        "turn": 0.25
      }
    ],
    [
      "Field",
      90,
      380,
      "end",
      {
        "shape": "box",
        "n": 11,
        "r": 92,
        "in": true,
        "turn": -0.25,
        "grow": true
      }
    ],
    [
      "Impact",
      380,
      60
    ],
    [
      "Field",
      460,
      155,
      "end",
      {
        "shape": "box",
        "r": 0,
        "size": 2.1,
        "fade": true
      }
    ]
  ],
  "sigil": [
    [
      "Ribbon",
      0,
      2400,
      "end",
      {
        "r": 88,
        "arc": 1.25,
        "n": 4,
        "turn": 1
      }
    ],
    [
      "Field",
      0,
      2400,
      "end",
      {
        "n": 6,
        "r": 57,
        "shape": "rune",
        "turn": -1,
        "stagger": true,
        "pulse": 0.5
      }
    ],
    [
      "Field",
      0,
      2400,
      "end",
      {
        "shape": "hex",
        "r": 0,
        "size": 2,
        "dots": true
      }
    ]
  ],
  "ward": [
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 68,
        "width": 6,
        "turn": 1,
        "n": 3,
        "arc": 1.94
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "hex",
        "ink": "outline",
        "n": 6,
        "r": 42,
        "size": 1.99,
        "turn": -1
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "box",
        "ink": "outline",
        "r": 0,
        "size": 0.74,
        "spin": -1
      }
    ]
  ],
  "mirror": [
    [
      "Field",
      0,
      490,
      "self",
      {
        "shape": "body",
        "row": 73,
        "n": 3,
        "size": 1.5,
        "pulse": 0.16,
        "ink": "main",
        "dots": true,
        "glass": true
      }
    ],
    [
      "Ribbon",
      0,
      450,
      "self",
      {
        "r": 105,
        "aspect": 0.32,
        "expand": true,
        "y": 32,
        "fade": true
      }
    ]
  ],
  "dispel": [
    [
      "Ribbon",
      0,
      450,
      "end",
      {
        "expand": true,
        "in": true,
        "turn": -1,
        "n": 4,
        "arc": 1.37
      }
    ],
    [
      "Field",
      0,
      345,
      "end",
      {
        "shape": "rune",
        "size": 3,
        "r": 0
      }
    ],
    [
      "Field",
      115,
      270,
      "end",
      {
        "shape": "bar",
        "tilt": -0.79,
        "size": 4.1,
        "r": 0,
        "ink": "ink"
      }
    ],
    [
      "Impact",
      185,
      60
    ],
    [
      "Shards",
      330,
      240,
      "end",
      {
        "n": 12
      }
    ]
  ],
  "summon": [
    [
      "Ribbon",
      0,
      845,
      "end",
      {
        "r": 126,
        "width": 6,
        "turn": 0.25
      }
    ],
    [
      "Ribbon",
      0,
      845,
      "end",
      {
        "r": 86,
        "width": 4,
        "turn": -0.33
      }
    ],
    [
      "Field",
      0,
      845,
      "end",
      {
        "shape": "bar",
        "r": 115,
        "n": 48,
        "turn": 0.17,
        "face": true,
        "size": 0.26
      }
    ],
    [
      "Field",
      0,
      845,
      "end",
      {
        "shape": "tileRune",
        "r": 102,
        "n": 8,
        "turn": 0.17,
        "face": true,
        "sequence": true
      }
    ],
    [
      "Field",
      0,
      845,
      "end",
      {
        "shape": "seal",
        "r": 0,
        "size": 5.28,
        "turn": -0.33,
        "tilt": -1.5707963267948966
      }
    ],
    [
      "Field",
      0,
      845,
      "end",
      {
        "shape": "seal",
        "r": 0,
        "size": 5.28,
        "turn": -0.33,
        "tilt": 1.5707963267948966
      }
    ],
    [
      "Impact",
      554
    ],
    [
      "Column",
      558,
      259,
      "end",
      {
        "height": 2.45,
        "rise": true,
        "path": [
          -0.14,
          0,
          -0.14,
          2.45,
          0.14,
          2.45,
          0.14,
          0
        ],
        "inlay": [
          -0.05,
          0,
          -0.05,
          2.45,
          0.05,
          2.45,
          0.05,
          0
        ]
      }
    ],
    [
      "Shockwave",
      642,
      358,
      "end",
      {
        "thin": true
      }
    ]
  ],
  "wall": [
    [
      "Band",
      0,
      2400,
      "start:end",
      {
        "width": 26,
        "dots": true
      }
    ],
    [
      "Link",
      0,
      2400,
      "start:end",
      {
        "shape": "box",
        "ink": "outline",
        "size": 1.58,
        "step": 32
      }
    ],
    [
      "Field",
      0,
      2400,
      "start",
      {
        "shape": "bar",
        "tilt": 1.57,
        "r": 0,
        "size": 3
      }
    ],
    [
      "Field",
      0,
      2400,
      "end",
      {
        "shape": "bar",
        "tilt": 1.57,
        "r": 0,
        "size": 3
      }
    ]
  ],
  "gravity": [
    [
      "Field",
      0,
      440,
      "end",
      {
        "n": 17,
        "shape": "shard",
        "turn": 0.46,
        "spread": 0.6,
        "in": true,
        "grow": true
      }
    ],
    [
      "Ribbon",
      0,
      485,
      "end",
      {
        "expand": true,
        "in": true,
        "width": 14,
        "n": 3,
        "arc": 3.3,
        "turn": -0.43,
        "twist": 0.72
      }
    ],
    [
      "Field",
      0,
      445,
      "end",
      {
        "shape": "hex",
        "r": 0,
        "size": 2.7,
        "ink": "ink",
        "grow": true
      }
    ],
    [
      "Impact",
      440,
      80
    ],
    [
      "Shockwave",
      440,
      220,
      "end",
      {
        "spikes": 15
      }
    ]
  ],
  "ray": [
    [
      "Band",
      0,
      2400,
      "start:end",
      {
        "width": 8,
        "pulse": 0.35
      }
    ],
    [
      "Link",
      0,
      360,
      "start:end",
      {
        "shape": "gem",
        "flow": 1,
        "step": 53,
        "size": 0.8,
        "ink": "light"
      }
    ],
    [
      "Field",
      0,
      460,
      "end",
      {
        "shape": "star",
        "size": 2.2,
        "r": 0,
        "pulse": 0.28
      }
    ]
  ],
  "echo": [
    [
      "Ribbon",
      0,
      386,
      "start:end",
      {
        "arc": 1.19,
        "angle": -0.595,
        "expand": true,
        "fade": true,
        "jitter": 4,
        "width": 19,
        "paper": false
      }
    ],
    [
      "Ribbon",
      79,
      386,
      "start:end",
      {
        "arc": 1.19,
        "angle": -0.595,
        "expand": true,
        "fade": true,
        "jitter": 4,
        "width": 5,
        "paper": true
      }
    ],
    [
      "Ribbon",
      154,
      386,
      "start:end",
      {
        "arc": 1.19,
        "angle": -0.595,
        "expand": true,
        "fade": true,
        "jitter": 4,
        "width": 19,
        "paper": false
      }
    ],
    [
      "Ribbon",
      233,
      386,
      "start:end",
      {
        "arc": 1.19,
        "angle": -0.595,
        "expand": true,
        "fade": true,
        "jitter": 4,
        "width": 5,
        "paper": true
      }
    ],
    [
      "Impact",
      84,
      60
    ],
    [
      "Field",
      12,
      350,
      "start:end",
      {
        "shape": "bar",
        "n": 9,
        "angle": -0.59,
        "arc": 1.29,
        "out": true,
        "face": true,
        "jitter": 4
      }
    ]
  ],
  "psy": [
    [
      "Band",
      0,
      255,
      "start:end",
      {
        "width": 1.8
      }
    ],
    [
      "Parabola",
      0,
      205,
      "start:end",
      {
        "shape": "needle",
        "size": 2.2
      }
    ],
    [
      "Impact",
      205,
      60
    ],
    [
      "Ribbon",
      205,
      320,
      "end",
      {
        "r": 40,
        "n": 5,
        "arc": 0.92,
        "width": 5,
        "turn": -0.28,
        "expand": true,
        "fade": true,
        "jitter": 4
      }
    ],
    [
      "Ribbon",
      231,
      320,
      "end",
      {
        "r": 66,
        "n": 5,
        "arc": 0.92,
        "width": 5,
        "turn": 0.29,
        "expand": true,
        "fade": true,
        "jitter": 4
      }
    ],
    [
      "Ribbon",
      257,
      320,
      "end",
      {
        "r": 98,
        "n": 5,
        "arc": 0.92,
        "width": 5,
        "turn": 0.29,
        "expand": true,
        "fade": true,
        "jitter": 4
      }
    ]
  ],
  "charm": [
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 42,
        "n": 2,
        "twist": 1,
        "arc": 6.4,
        "y": -73,
        "turn": 1,
        "width": 6
      }
    ],
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 34,
        "n": 2,
        "twist": 1,
        "arc": 6.4,
        "y": -73,
        "angle": 0.52,
        "turn": 1,
        "width": 4,
        "paper": true
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "r": 54,
        "n": 6,
        "shape": "gem",
        "size": 0.6,
        "pulse": 0.55,
        "stagger": true,
        "turn": -1,
        "y": -73
      }
    ]
  ],
  "song": [
    [
      "Parabola",
      0,
      457,
      "start:end",
      {
        "shape": "note",
        "lift": 90,
        "tail": 6,
        "trail": "note",
        "size": 1.65
      }
    ],
    [
      "Field",
      408,
      246,
      "end",
      {
        "shape": "star",
        "r": 0,
        "size": 2.9,
        "fade": true
      }
    ],
    [
      "Field",
      422,
      313,
      "end",
      {
        "shape": "star",
        "n": 8,
        "r": 86,
        "out": true,
        "fade": true
      }
    ]
  ],
  "illusion": [
    [
      "Field",
      0,
      584,
      "self",
      {
        "shape": "body",
        "size": 2.6,
        "x": 0,
        "y": -12,
        "r": 0,
        "ink": "dark",
        "jitter": 9
      }
    ],
    [
      "Field",
      0,
      584,
      "self",
      {
        "shape": "body",
        "size": 2.6,
        "x": 12,
        "y": 6,
        "r": 0,
        "ink": "light",
        "jitter": 21
      }
    ],
    [
      "Field",
      0,
      584,
      "self",
      {
        "shape": "body",
        "size": 2.6,
        "x": -6,
        "y": 0,
        "r": 0,
        "ink": "outline",
        "jitter": 3
      }
    ]
  ],
  "jet": [
    [
      "Band",
      0,
      370,
      "start:end",
      {
        "width": 19,
        "travel": true,
        "fade": true
      }
    ],
    [
      "Impact",
      165,
      60
    ],
    [
      "Field",
      165,
      372,
      "end",
      {
        "shape": "foam",
        "n": 16,
        "r": 134,
        "aspect": 0.59,
        "out": true,
        "spread": 0.87,
        "fade": true,
        "face": true,
        "varied": true
      }
    ]
  ],
  "tide": [
    [
      "Ribbon",
      0,
      506,
      "start:end",
      {
        "arc": 1.25,
        "angle": -0.625,
        "expand": true,
        "width": 33,
        "dots": false,
        "fade": true
      }
    ],
    [
      "Field",
      0,
      506,
      "start:end",
      {
        "shape": "crest",
        "n": 10,
        "angle": -0.56,
        "arc": 1.25,
        "face": true,
        "out": true,
        "size": 1.36,
        "varied": true,
        "ink": "main"
      }
    ],
    [
      "Ribbon",
      108,
      506,
      "start:end",
      {
        "arc": 1.25,
        "angle": -0.625,
        "expand": true,
        "width": 33,
        "dots": true,
        "fade": true
      }
    ],
    [
      "Field",
      108,
      506,
      "start:end",
      {
        "shape": "crest",
        "n": 10,
        "angle": -0.56,
        "arc": 1.25,
        "face": true,
        "out": true,
        "size": 1.36,
        "varied": true,
        "ink": "light"
      }
    ],
    [
      "Ribbon",
      216,
      506,
      "start:end",
      {
        "arc": 1.25,
        "angle": -0.625,
        "expand": true,
        "width": 33,
        "dots": false,
        "fade": true
      }
    ],
    [
      "Field",
      216,
      506,
      "start:end",
      {
        "shape": "crest",
        "n": 10,
        "angle": -0.56,
        "arc": 1.25,
        "face": true,
        "out": true,
        "size": 1.36,
        "varied": true,
        "ink": "main"
      }
    ],
    [
      "Impact",
      86,
      60
    ]
  ],
  "vortex": [
    [
      "Ribbon",
      0,
      2400,
      "end",
      {
        "twist": 0.94,
        "n": 3,
        "turn": -1,
        "arc": 5.6,
        "width": 18,
        "taper": true,
        "dots": true
      }
    ],
    [
      "Field",
      0,
      2400,
      "end",
      {
        "n": 18,
        "shape": "foam",
        "turn": -1,
        "in": true,
        "stagger": true,
        "face": true,
        "tilt": 1.2,
        "fade": true
      }
    ],
    [
      "Ribbon",
      0,
      2400,
      "end",
      {
        "r": 26,
        "width": 13
      }
    ]
  ],
  "bubble": [
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 64,
        "width": 5
      }
    ],
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 57,
        "width": 3,
        "paper": true
      }
    ],
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "angle": 3.39,
        "arc": 1.31,
        "taper": true,
        "width": 13,
        "r": 52
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "foam",
        "ink": "paper",
        "n": 3,
        "arc": 1.02,
        "angle": 0.46,
        "r": 48,
        "size": 0.52,
        "face": true,
        "tilt": 1.57,
        "pulse": 0.17
      }
    ]
  ],
  "armor": [
    [
      "Field",
      0,
      690,
      "self",
      {
        "shape": "plate",
        "angle": 0,
        "r": 38,
        "face": true,
        "tilt": -1.57,
        "size": 1.35,
        "dots": false,
        "snap": 48
      }
    ],
    [
      "Field",
      83,
      607,
      "self",
      {
        "shape": "plate",
        "angle": 1.57,
        "r": 38,
        "face": true,
        "tilt": -1.57,
        "size": 1.35,
        "dots": true,
        "snap": 48
      }
    ],
    [
      "Field",
      166,
      524,
      "self",
      {
        "shape": "plate",
        "angle": 3.14,
        "r": 38,
        "face": true,
        "tilt": -1.57,
        "size": 1.35,
        "dots": false,
        "snap": 48
      }
    ],
    [
      "Field",
      249,
      441,
      "self",
      {
        "shape": "plate",
        "angle": 4.71,
        "r": 38,
        "face": true,
        "tilt": -1.57,
        "size": 1.35,
        "dots": true,
        "snap": 48
      }
    ]
  ],
  "swift": [
    [
      "Field",
      0,
      780,
      "self",
      {
        "shape": "box",
        "r": 0,
        "x": -9,
        "y": 51,
        "n": 4,
        "stagger": true,
        "slide": -62,
        "size": 0.67,
        "fade": true,
        "ink": "light"
      }
    ],
    [
      "Field",
      0,
      670,
      "self",
      {
        "r": 0,
        "shape": "bar",
        "x": -14,
        "y": 32,
        "size": 0.63,
        "pulse": 0.2
      }
    ],
    [
      "Field",
      0,
      670,
      "self",
      {
        "r": 0,
        "shape": "bar",
        "x": -12,
        "y": 41,
        "size": 1.03,
        "pulse": 0.2
      }
    ],
    [
      "Field",
      0,
      670,
      "self",
      {
        "r": 0,
        "shape": "bar",
        "x": -14,
        "y": 50,
        "size": 0.63,
        "pulse": 0.2
      }
    ],
    [
      "Field",
      0,
      1050,
      "self",
      {
        "shape": "boot",
        "x": 23,
        "y": 43,
        "r": 0,
        "size": 0.94,
        "bob": 3
      }
    ],
    [
      "Field",
      0,
      1050,
      "self",
      {
        "shape": "wing",
        "x": 20,
        "y": 39,
        "r": 0,
        "size": 0.91,
        "bob": 3,
        "ink": "paper"
      }
    ]
  ],
  "might": [
    [
      "Field",
      0,
      1280,
      "self",
      {
        "shape": "chevron",
        "n": 3,
        "stagger": true,
        "r": 0,
        "y": -38,
        "drift": -76,
        "fade": true,
        "size": 1.69
      }
    ],
    [
      "Ribbon",
      0,
      830,
      "self",
      {
        "r": 66,
        "expand": true,
        "aspect": 0.44,
        "y": 19,
        "fade": true
      }
    ]
  ],
  "veil": [
    [
      "Dashes",
      0,
      690,
      "self",
      {
        "frame": 22,
        "width": 2
      }
    ],
    [
      "Field",
      0,
      580,
      "self",
      {
        "shape": "bar",
        "size": 0.86,
        "r": 0,
        "y": 15,
        "drift": -31,
        "jitter": 16,
        "n": 3,
        "stagger": true,
        "ink": "light"
      }
    ]
  ],
  "bind": [
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 54,
        "y": 26,
        "aspect": 0.41,
        "width": 12,
        "dots": true
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "chain",
        "r": 51,
        "n": 10,
        "face": true,
        "tilt": 1.57,
        "turn": 0,
        "size": 1.18
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "lock",
        "r": 0,
        "y": 33,
        "size": 1.34,
        "pulse": 0.08
      }
    ]
  ],
  "daze": [
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 54,
        "y": -51,
        "aspect": 0.34,
        "width": 3
      }
    ],
    [
      "Field",
      0,
      1580,
      "self",
      {
        "shape": "star",
        "r": 54,
        "n": 4,
        "aspect": 0.34,
        "turn": 1,
        "y": -51,
        "spin": -1,
        "stagger": true,
        "pulse": 0.42
      }
    ]
  ],
  "focus": [
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 53,
        "width": 5,
        "arc": 1.11,
        "n": 4,
        "turn": 0.25
      }
    ],
    [
      "Field",
      0,
      720,
      "self",
      {
        "shape": "mark",
        "r": 50,
        "n": 4,
        "face": true,
        "tilt": 1.57,
        "pulse": 0.33
      }
    ],
    [
      "Ribbon",
      0,
      1480,
      "self",
      {
        "r": 82,
        "in": true,
        "expand": true,
        "fade": true
      }
    ]
  ],
  "fate": [
    [
      "Field",
      0,
      510,
      "self",
      {
        "shape": "dice",
        "r": 0,
        "y": -48,
        "drift": -38,
        "size": 2.42,
        "spin": 1,
        "dots": true
      }
    ],
    [
      "Impact",
      203,
      60
    ],
    [
      "Field",
      203,
      372,
      "self",
      {
        "shape": "star",
        "r": 70,
        "n": 8,
        "fade": true,
        "out": true,
        "y": -67
      }
    ]
  ],
  "duel": [
    [
      "Dashes",
      0,
      410,
      "start:end",
      {
        "width": 5
      }
    ],
    [
      "Field",
      0,
      790,
      "start",
      {
        "shape": "linkArrow",
        "r": 0,
        "y": -48,
        "tilt": 0,
        "pulse": 0.17,
        "size": 1.55
      }
    ],
    [
      "Field",
      0,
      790,
      "end",
      {
        "shape": "linkArrow",
        "r": 0,
        "y": -48,
        "tilt": 3.141592653589793,
        "pulse": 0.17,
        "size": 1.55
      }
    ]
  ],
  "bleed": [
    [
      "Field",
      0,
      1270,
      "self",
      {
        "shape": "drop",
        "n": 6,
        "stagger": true,
        "r": 31,
        "aspect": 0.25,
        "drift": 70,
        "y": 12,
        "varied": true,
        "fade": true
      }
    ],
    [
      "Ribbon",
      0,
      630,
      "self",
      {
        "r": 36,
        "aspect": 0.22,
        "y": 73,
        "width": 11,
        "expand": true,
        "fade": true
      }
    ]
  ],
  "mute": [
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "mouth",
        "r": 0,
        "y": -58,
        "size": 1.76
      }
    ],
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 34,
        "width": 4,
        "y": -58
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "bar",
        "r": 0,
        "y": -58,
        "tilt": -0.73,
        "size": 1.85,
        "ink": "ink"
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "bar",
        "r": 0,
        "y": -58,
        "tilt": 0.73,
        "size": 1.85,
        "ink": "ink"
      }
    ]
  ],
  "shaft": [
    [
      "Parabola",
      0,
      328,
      "start:end",
      {
        "shape": "shaft",
        "size": 1.35,
        "tail": 4,
        "trail": "bar"
      }
    ],
    [
      "Impact",
      328,
      60
    ],
    [
      "Field",
      328,
      232,
      "end",
      {
        "shape": "bar",
        "n": 8,
        "r": 56,
        "out": true,
        "face": true,
        "fade": true
      }
    ]
  ],
  "shell": [
    [
      "Field",
      0,
      150,
      "start",
      {
        "shape": "star",
        "size": 2.8,
        "r": 0,
        "fade": true
      }
    ],
    [
      "Band",
      0,
      168,
      "start:end",
      {
        "width": 2.8,
        "travel": true
      }
    ],
    [
      "Parabola",
      0,
      168,
      "start:end",
      {
        "shape": "shell",
        "size": 1.45
      }
    ],
    [
      "Impact",
      168,
      60
    ],
    [
      "Shards",
      168,
      178,
      "end",
      {
        "n": 7
      }
    ]
  ],
  "knife": [
    [
      "Parabola",
      0,
      329,
      "start:end",
      {
        "shape": "knife",
        "spin": 2,
        "size": 1.75,
        "lift": 55,
        "tail": 3,
        "trail": "knife"
      }
    ],
    [
      "Impact",
      329,
      60
    ],
    [
      "Parabola",
      329,
      335,
      "end:start",
      {
        "shape": "knife",
        "size": 1.71,
        "lift": 63,
        "spin": -2,
        "tail": 4,
        "trail": "knife"
      }
    ]
  ],
  "volley": [
    [
      "Parabola",
      0,
      377,
      "start:end",
      {
        "shape": "shaft",
        "n": 5,
        "split": 54,
        "tail": 5,
        "trail": "bar",
        "arc": 0.73
      }
    ],
    [
      "Impact",
      377,
      60
    ],
    [
      "Field",
      377,
      204,
      "start:end",
      {
        "shape": "star",
        "r": 0,
        "n": 5,
        "column": 54,
        "fade": true
      }
    ]
  ],
  "toss": [
    [
      "Parabola",
      0,
      427,
      "start:end",
      {
        "shape": "box",
        "size": 1.25,
        "spin": 1,
        "lift": 156,
        "tail": 7,
        "trail": "gem"
      }
    ],
    [
      "Impact",
      427,
      60
    ],
    [
      "Shockwave",
      427,
      241,
      "end",
      {
        "spikes": 9
      }
    ],
    [
      "Shards",
      427,
      350,
      "end",
      {
        "n": 10,
        "blocks": true
      }
    ]
  ],
  "barrage": [
    [
      "Field",
      0,
      558,
      "end",
      {
        "shape": "shaft",
        "r": 158,
        "n": 6,
        "fall": 378,
        "tilt": 1.21,
        "shake": true,
        "x": 0,
        "y": 0,
        "seed": 0
      }
    ],
    [
      "Field",
      72,
      558,
      "end",
      {
        "shape": "shaft",
        "r": 158,
        "n": 6,
        "fall": 378,
        "tilt": 1.21,
        "shake": true,
        "x": 23,
        "y": 39,
        "seed": 10
      }
    ],
    [
      "Field",
      137,
      558,
      "end",
      {
        "shape": "shaft",
        "r": 158,
        "n": 6,
        "fall": 378,
        "tilt": 1.21,
        "shake": true,
        "x": 46,
        "y": 78,
        "seed": 20
      }
    ],
    [
      "Impact",
      358,
      60
    ]
  ],
  "ricochet": [
    [
      "Parabola",
      0,
      212,
      "start:end",
      {
        "shape": "knife",
        "size": 1.5,
        "spin": 1.6,
        "tail": 5,
        "trail": "bar"
      }
    ],
    [
      "Impact",
      193,
      44
    ],
    [
      "Field",
      193,
      207,
      "end",
      {
        "shape": "star",
        "r": 0,
        "size": 1.9,
        "fade": true
      }
    ],
    [
      "Parabola",
      166,
      212,
      "end:B",
      {
        "shape": "knife",
        "size": 1.5,
        "spin": 1.6,
        "tail": 5,
        "trail": "bar"
      }
    ],
    [
      "Impact",
      359,
      44
    ],
    [
      "Field",
      359,
      207,
      "B",
      {
        "shape": "star",
        "r": 0,
        "size": 1.9,
        "fade": true
      }
    ],
    [
      "Parabola",
      332,
      212,
      "B:A",
      {
        "shape": "knife",
        "size": 1.5,
        "spin": 1.6,
        "tail": 5,
        "trail": "bar"
      }
    ],
    [
      "Impact",
      525,
      44
    ],
    [
      "Field",
      525,
      207,
      "A",
      {
        "shape": "star",
        "r": 0,
        "size": 1.9,
        "fade": true
      }
    ]
  ],
  "bramble": [
    [
      "Field",
      0,
      2400,
      "end",
      {
        "shape": "thorn",
        "n": 9,
        "r": 48,
        "face": true,
        "turn": 1,
        "tilt": 1.57,
        "size": 1.42
      }
    ],
    [
      "Field",
      0,
      2400,
      "end",
      {
        "shape": "leaf",
        "r": 39,
        "n": 5,
        "turn": -1,
        "pulse": 0.29,
        "stagger": true
      }
    ],
    [
      "Field",
      0,
      3200,
      "end",
      {
        "shape": "thorn",
        "n": 7,
        "r": 26,
        "tilt": 1.57,
        "face": true,
        "turn": -1,
        "ink": "dark",
        "grow": true,
        "stagger": true
      }
    ]
  ],
  "quake": [
    [
      "Link",
      0,
      575,
      "start:end",
      {
        "shape": "crack",
        "size": 1.38,
        "step": 27,
        "wave": 7,
        "ink": "dark"
      }
    ],
    [
      "Parabola",
      0,
      336,
      "start:end",
      {
        "shape": "rock",
        "size": 0.7,
        "tail": 5,
        "trail": "rock",
        "lift": 25
      }
    ],
    [
      "Impact",
      298,
      60
    ],
    [
      "Field",
      298,
      388,
      "end",
      {
        "shape": "rock",
        "n": 10,
        "r": 92,
        "out": true,
        "fade": true,
        "spin": 1,
        "spread": 1,
        "varied": true
      }
    ]
  ],
  "boulder": [
    [
      "Parabola",
      0,
      455,
      "start:end",
      {
        "shape": "rock",
        "size": 2.5,
        "lift": 130,
        "tail": 3,
        "spin": 0.67,
        "trail": "shard",
        "ink": "dark"
      }
    ],
    [
      "Impact",
      455,
      80
    ],
    [
      "GroundPatch",
      455,
      280,
      "end",
      {
        "rays": 9
      }
    ],
    [
      "Shards",
      455,
      330,
      "end",
      {
        "n": 9,
        "blocks": true
      }
    ]
  ],
  "vine": [
    [
      "Ribbon",
      0,
      735,
      "self",
      {
        "r": 63,
        "aspect": 0.48,
        "n": 2,
        "twist": 0.68,
        "turn": 1,
        "arc": 6.1,
        "width": 6,
        "y": -20
      }
    ],
    [
      "Field",
      0,
      745,
      "self",
      {
        "shape": "leaf",
        "n": 10,
        "r": 54,
        "aspect": 0.4,
        "turn": 1,
        "drift": -88,
        "spin": -1,
        "stagger": true
      }
    ],
    [
      "Field",
      230,
      512,
      "self",
      {
        "shape": "cross",
        "r": 0,
        "y": -62,
        "drift": -33,
        "size": 1.4,
        "fade": true
      }
    ]
  ],
  "wind": [
    [
      "Ribbon",
      0,
      1320,
      "end",
      {
        "r": 51,
        "aspect": 0.38,
        "y": 0,
        "taper": true,
        "turn": 1,
        "angle": 0,
        "arc": 4.96,
        "width": 23,
        "dots": false
      }
    ],
    [
      "Ribbon",
      40,
      1200,
      "end",
      {
        "r": 76,
        "aspect": 0.38,
        "y": -39,
        "taper": true,
        "turn": 1,
        "angle": 1,
        "arc": 4.96,
        "width": 23,
        "dots": true
      }
    ],
    [
      "Ribbon",
      80,
      1080,
      "end",
      {
        "r": 101,
        "aspect": 0.38,
        "y": -78,
        "taper": true,
        "turn": 1,
        "angle": 2,
        "arc": 4.96,
        "width": 23,
        "dots": false
      }
    ],
    [
      "Ribbon",
      120,
      960,
      "end",
      {
        "r": 126,
        "aspect": 0.38,
        "y": -117,
        "taper": true,
        "turn": 1,
        "angle": 3,
        "arc": 4.96,
        "width": 23,
        "dots": true
      }
    ]
  ],
  "sand": [
    [
      "Field",
      0,
      2400,
      "end",
      {
        "n": 23,
        "shape": "bar",
        "scatter": true,
        "varied": true,
        "aspect": 0.56,
        "jitter": 22,
        "ink": "dark",
        "gust": true
      }
    ],
    [
      "Field",
      0,
      2400,
      "end",
      {
        "n": 27,
        "shape": "box",
        "size": 0.56,
        "scatter": true,
        "drift": -66,
        "stagger": true,
        "spin": 2,
        "aspect": 0.62,
        "fade": true
      }
    ]
  ],
  "crit": [
    [
      "Impact",
      82,
      80
    ],
    [
      "Field",
      82,
      359,
      "end",
      {
        "shape": "star",
        "r": 0,
        "size": 5,
        "dots": true,
        "fade": true
      }
    ],
    [
      "Field",
      82,
      273,
      "end",
      {
        "shape": "mark",
        "r": 88,
        "n": 4,
        "angle": 0.785,
        "face": true,
        "tilt": -1.57,
        "out": true,
        "fade": true
      }
    ]
  ],
  "bash": [
    [
      "Field",
      0,
      219,
      "end",
      {
        "shape": "box",
        "size": 1.57,
        "r": 0,
        "grow": true
      }
    ],
    [
      "Impact",
      86,
      60
    ],
    [
      "Ribbon",
      86,
      294,
      "end",
      {
        "expand": true,
        "width": 16,
        "fade": true,
        "r": 82
      }
    ],
    [
      "Field",
      86,
      287,
      "end",
      {
        "shape": "guard",
        "size": 1.54,
        "r": 0,
        "ink": "light",
        "fade": true
      }
    ]
  ],
  "spin": [
    [
      "Ribbon",
      0,
      514,
      "self",
      {
        "turn": 1.5,
        "r": 89,
        "n": 2,
        "arc": 2.91,
        "taper": true,
        "width": 19
      }
    ],
    [
      "Ribbon",
      0,
      511,
      "self",
      {
        "r": 64,
        "width": 4,
        "arc": 4.91,
        "turn": -2
      }
    ],
    [
      "Impact",
      85,
      60
    ]
  ],
  "cleave": [
    [
      "Slash",
      0,
      346,
      "end",
      {
        "angle": 1.57,
        "curvature": 14,
        "span": 66
      }
    ],
    [
      "Impact",
      102,
      80
    ],
    [
      "GroundPatch",
      102,
      349,
      "end",
      {
        "rays": 7,
        "reach": 1.2,
        "weight": 0.45
      }
    ]
  ],
  "parry": [
    [
      "Ribbon",
      0,
      296,
      "self",
      {
        "r": 62,
        "angle": -0.94,
        "arc": 1.92,
        "width": 11,
        "dots": true
      }
    ],
    [
      "Impact",
      81,
      60
    ],
    [
      "Field",
      81,
      260,
      "self",
      {
        "shape": "star",
        "r": 0,
        "x": 53,
        "size": 1.6,
        "fade": true
      }
    ],
    [
      "Field",
      81,
      217,
      "self",
      {
        "shape": "bar",
        "r": 63,
        "n": 7,
        "angle": -1.37,
        "arc": 2.75,
        "x": 54,
        "face": true,
        "spread": 0.6,
        "out": true,
        "fade": true
      }
    ]
  ],
  "frost": [
    [
      "Assemble",
      0,
      3100,
      "end",
      {
        "ground": true,
        "hull": [
          -98,
          -11,
          -78,
          -58,
          -24,
          -89,
          20,
          -83,
          72,
          -61,
          95,
          -14,
          86,
          38,
          42,
          79,
          -12,
          90,
          -61,
          68,
          -91,
          37
        ],
        "faces": [
          [
            "paper",
            [
              -82,
              9,
              -26,
              -63,
              -12,
              -65,
              -74,
              6
            ]
          ],
          [
            "paper",
            [
              -63,
              1,
              -29,
              -37,
              -31,
              -30
            ]
          ],
          [
            "paper",
            [
              22,
              60,
              76,
              -7,
              74,
              7,
              31,
              59
            ]
          ],
          [
            "light",
            [
              -25,
              78,
              -1,
              46,
              6,
              46
            ]
          ]
        ],
        "cracks": [
          [
            0,
            [
              -83,
              48,
              -42,
              24,
              -32,
              26,
              -8,
              8
            ]
          ],
          [
            0,
            [
              26,
              -81,
              17,
              -52,
              24,
              -42,
              13,
              -23
            ]
          ],
          [
            0,
            [
              86,
              32,
              57,
              25,
              43,
              29,
              32,
              24
            ]
          ]
        ]
      }
    ],
    [
      "Lattice",
      0,
      3100,
      "end",
      {
        "sites": [
          [
            -0.53,
            -0.23
          ],
          [
            0.04,
            -0.04
          ],
          [
            0.52,
            -0.3
          ],
          [
            -0.26,
            0.52
          ],
          [
            0.28,
            0.46
          ]
        ],
        "shapes": [
          "frostStar"
        ],
        "size": 1.39
      }
    ]
  ],
  "icewall": [
    [
      "Link",
      0,
      2400,
      "start:end",
      {
        "shape": "icicle",
        "size": 2.1,
        "step": 34,
        "alt": "light",
        "wave": 5,
        "break": true,
        "rise": 1
      }
    ],
    [
      "Link",
      0,
      2400,
      "start:end",
      {
        "shape": "snow",
        "size": 0.64,
        "step": 57,
        "flow": 1,
        "ink": "paper"
      }
    ]
  ],
  "blizzard": [
    [
      "Field",
      0,
      4500,
      "end",
      {
        "shape": "frostStar",
        "n": 10,
        "snowfall": 1,
        "size": 0.87,
        "spin": 1
      }
    ],
    [
      "Field",
      0,
      3600,
      "end",
      {
        "shape": "gem",
        "n": 15,
        "snowfall": 2,
        "size": 0.51,
        "ink": "light"
      }
    ],
    [
      "Field",
      0,
      2700,
      "end",
      {
        "shape": "windStroke",
        "n": 3,
        "snowfall": 3,
        "size": 0.73,
        "tilt": 0.17,
        "ink": "paper"
      }
    ]
  ],
  "burn": [
    [
      "Field",
      0,
      940,
      "self",
      {
        "shape": "star",
        "r": 39,
        "n": 6,
        "aspect": 0.4,
        "drift": -51,
        "stagger": true,
        "fade": true
      }
    ],
    [
      "Flames",
      0,
      1000,
      "self",
      {
        "n": 3
      }
    ]
  ],
  "meteor": [
    [
      "Field",
      0,
      475,
      "end",
      {
        "shape": "rock",
        "r": 0,
        "fall": 362,
        "size": 3.56,
        "dots": true,
        "spin": 0.25
      }
    ],
    [
      "Flames",
      0,
      475,
      "end",
      {
        "n": 2,
        "fall": 362
      }
    ],
    [
      "Impact",
      307,
      80
    ],
    [
      "Shockwave",
      307,
      294,
      "end",
      {
        "spikes": 14
      }
    ],
    [
      "Shards",
      307,
      386,
      "end",
      {
        "n": 18,
        "blocks": true
      }
    ]
  ],
  "thunder": [
    [
      "Field",
      0,
      2400,
      "end",
      {
        "shape": "storm",
        "r": 0,
        "y": -153,
        "size": 3.75,
        "dots": true,
        "jitter": 3
      }
    ],
    [
      "Weather",
      0,
      3300,
      "end",
      {
        "n": 6
      }
    ]
  ],
  "static": [
    [
      "Lattice",
      0,
      3200,
      "end",
      {
        "sites": [
          [
            -0.74,
            -0.19
          ],
          [
            -0.48,
            -0.54
          ],
          [
            -0.08,
            -0.39
          ],
          [
            0.26,
            -0.81
          ],
          [
            0.59,
            -0.55
          ],
          [
            0.78,
            -0.06
          ],
          [
            0.35,
            0.07
          ],
          [
            0.12,
            0.49
          ],
          [
            0.57,
            0.59
          ],
          [
            -0.24,
            0.79
          ],
          [
            -0.61,
            0.42
          ],
          [
            -0.86,
            0.19
          ],
          [
            -0.34,
            0.08
          ]
        ],
        "shapes": [
          "gem",
          "cross",
          "gem"
        ],
        "size": 0.78,
        "links": 2
      }
    ]
  ],
  "acid": [
    [
      "Parabola",
      0,
      311,
      "start:end",
      {
        "shape": "orb",
        "size": 1.6,
        "tail": 5,
        "trail": "drop",
        "lift": 130
      }
    ],
    [
      "Impact",
      311,
      60
    ],
    [
      "Field",
      311,
      462,
      "end",
      {
        "shape": "splash",
        "r": 0,
        "size": 3.41,
        "dots": true
      }
    ],
    [
      "Field",
      311,
      410,
      "end",
      {
        "shape": "drop",
        "n": 14,
        "r": 113,
        "aspect": 0.57,
        "out": true,
        "spread": 0.72,
        "fade": true
      }
    ]
  ],
  "corrode": [
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "crack",
        "r": 30,
        "n": 4,
        "tilt": 1.57,
        "face": true,
        "size": 1.15
      }
    ],
    [
      "Field",
      0,
      1710,
      "self",
      {
        "shape": "box",
        "n": 7,
        "r": 29,
        "aspect": 0.5,
        "stagger": true,
        "y": 6,
        "drift": 63,
        "fade": true,
        "varied": true
      }
    ]
  ],
  "spores": [
    [
      "Field",
      0,
      182,
      "end",
      {
        "shape": "spore",
        "size": 3.4,
        "r": 0,
        "dots": true,
        "grow": true
      }
    ],
    [
      "Impact",
      182,
      60
    ],
    [
      "Field",
      182,
      536,
      "end",
      {
        "shape": "orb",
        "n": 38,
        "size": 0.87,
        "r": 155,
        "spread": 0.92,
        "out": true,
        "drift": -66,
        "fade": true,
        "varied": true
      }
    ]
  ],
  "stinger": [
    [
      "Parabola",
      0,
      291,
      "start:end",
      {
        "shape": "needle",
        "tail": 3,
        "trail": "drop",
        "size": 1.53
      }
    ],
    [
      "Impact",
      291,
      60
    ],
    [
      "Field",
      291,
      364,
      "end",
      {
        "shape": "crack",
        "r": 44,
        "n": 7,
        "face": true,
        "out": true,
        "spread": 0.72
      }
    ],
    [
      "Field",
      291,
      314,
      "end",
      {
        "shape": "orb",
        "r": 0,
        "size": 1.23
      }
    ]
  ],
  "bless": [
    [
      "Ribbon",
      0,
      2400,
      "self",
      {
        "r": 46,
        "y": -56,
        "aspect": 0.33,
        "width": 8
      }
    ],
    [
      "Field",
      0,
      4500,
      "self",
      {
        "shape": "bar",
        "r": 47,
        "n": 18,
        "y": -56,
        "aspect": 0.34,
        "face": true,
        "size": 0.29,
        "turn": 1
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "star",
        "r": 55,
        "n": 6,
        "aspect": 0.52,
        "y": -68,
        "stagger": true,
        "pulse": 0.59,
        "size": 0.59,
        "turn": -1
      }
    ]
  ],
  "revive": [
    [
      "Field",
      0,
      424,
      "self",
      {
        "shape": "body",
        "tilt": 1.57,
        "r": 0,
        "size": 1.83,
        "ink": "ink"
      }
    ],
    [
      "Column",
      191,
      639,
      "self",
      {
        "height": 6,
        "path": [
          -0.64,
          0,
          -0.64,
          -8,
          0.64,
          -8,
          0.64,
          0
        ],
        "inlay": [
          -0.48,
          0,
          -0.48,
          -8,
          0.48,
          -8,
          0.48,
          0
        ]
      }
    ],
    [
      "Impact",
      434,
      80
    ],
    [
      "Field",
      434,
      531,
      "self",
      {
        "shape": "body",
        "size": 1.86,
        "r": 0,
        "drift": -53
      }
    ],
    [
      "Field",
      434,
      510,
      "self",
      {
        "shape": "cross",
        "r": 0,
        "y": -112,
        "size": 1.72,
        "pulse": 0.34
      }
    ],
    [
      "Shockwave",
      434,
      283,
      "self",
      {
        "thin": true
      }
    ]
  ],
  "cleanse": [
    [
      "Field",
      0,
      385,
      "end",
      {
        "shape": "splash",
        "ink": "ink",
        "size": 3,
        "r": 0,
        "fade": true
      }
    ],
    [
      "Impact",
      76,
      60
    ],
    [
      "Ribbon",
      76,
      437,
      "end",
      {
        "expand": true,
        "width": 14,
        "paper": true
      }
    ],
    [
      "Field",
      76,
      483,
      "end",
      {
        "shape": "shard",
        "r": 131,
        "n": 19,
        "ink": "ink",
        "out": true,
        "spread": 0.63,
        "spin": 1,
        "fade": true
      }
    ],
    [
      "Field",
      130,
      319,
      "end",
      {
        "shape": "star",
        "r": 0,
        "size": 2.6
      }
    ]
  ],
  "sanctuary": [
    [
      "Ribbon",
      0,
      2400,
      "end",
      {
        "aspect": 0.57,
        "width": 13,
        "dots": true
      }
    ],
    [
      "Field",
      0,
      2400,
      "end",
      {
        "shape": "hex",
        "n": 10,
        "aspect": 0.57,
        "size": 2.8,
        "ink": "outline",
        "y": -29
      }
    ],
    [
      "Field",
      0,
      2400,
      "end",
      {
        "shape": "cross",
        "n": 10,
        "aspect": 0.57,
        "size": 0.91,
        "ink": "light",
        "y": -29,
        "stagger": true,
        "pulse": 0.21
      }
    ],
    [
      "Ribbon",
      0,
      2400,
      "end",
      {
        "aspect": 0.57,
        "y": -53,
        "width": 5,
        "paper": true
      }
    ]
  ],
  "drain": [
    [
      "Parabola",
      0,
      595,
      "end:start",
      {
        "shape": "shard",
        "size": 1.46,
        "fan": 74,
        "n": 3,
        "tail": 6,
        "trail": "drop",
        "ink": "ink"
      }
    ],
    [
      "Field",
      557,
      230,
      "start",
      {
        "shape": "star",
        "r": 0,
        "fade": true,
        "size": 2
      }
    ],
    [
      "Impact",
      67,
      43,
      "invert"
    ]
  ],
  "bones": [
    [
      "Field",
      0,
      448,
      "end",
      {
        "shape": "splash",
        "r": 0,
        "size": 4,
        "ink": "ink"
      }
    ],
    [
      "Impact",
      80,
      60
    ],
    [
      "Field",
      80,
      377,
      "end",
      {
        "shape": "bone",
        "n": 6,
        "r": 83,
        "face": true,
        "tilt": 1.57,
        "ink": "paper",
        "out": true,
        "varied": true,
        "size": 2.05
      }
    ]
  ],
  "fear": [
    [
      "Impact",
      92,
      80,
      "invert"
    ],
    [
      "Field",
      92,
      270,
      "self",
      {
        "shape": "mark",
        "r": 76,
        "n": 17,
        "ink": "ink",
        "out": true,
        "tilt": 1.57,
        "face": true,
        "size": 1.6,
        "varied": true
      }
    ],
    [
      "Ribbon",
      92,
      311,
      "self",
      {
        "r": 57,
        "expand": true,
        "fade": true,
        "width": 11,
        "black": true
      }
    ]
  ],
  "death": [
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "skull",
        "r": 0,
        "y": -68,
        "size": 1.94,
        "ink": "ink"
      }
    ],
    [
      "Ribbon",
      0,
      1630,
      "self",
      {
        "n": 5,
        "arc": 0.95,
        "width": 6,
        "r": 44,
        "y": -68,
        "turn": 0.2,
        "black": true,
        "fracture": 0.36
      }
    ]
  ],
  "curse": [
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "chain",
        "n": 7,
        "r": 52,
        "turn": 1,
        "face": true,
        "tilt": 1.57,
        "ink": "ink"
      }
    ],
    [
      "Field",
      0,
      2400,
      "self",
      {
        "shape": "gem",
        "n": 3,
        "r": 51,
        "turn": -1,
        "pulse": 0.48,
        "stagger": true
      }
    ]
  ],
  "step": [
    [
      "Field",
      0,
      440,
      "start",
      {
        "shape": "splash",
        "size": 3.39,
        "r": 0,
        "ink": "ink",
        "fade": true
      }
    ],
    [
      "Field",
      185,
      440,
      "end",
      {
        "shape": "splash",
        "size": 3.39,
        "r": 0,
        "ink": "ink",
        "fade": true
      }
    ],
    [
      "Impact",
      240,
      60,
      "invert"
    ],
    [
      "Ribbon",
      216,
      340,
      "end",
      {
        "angle": -2.5,
        "arc": 3.4,
        "r": 90,
        "taper": true,
        "width": 25,
        "turn": 0.61,
        "black": true
      }
    ]
  ],
  "reap": [
    [
      "Ribbon",
      0,
      518,
      "end",
      {
        "angle": 0.54,
        "arc": 3.54,
        "r": 169,
        "taper": true,
        "width": 48,
        "turn": 0.41,
        "black": true
      }
    ],
    [
      "Impact",
      80,
      65,
      "invert"
    ],
    [
      "Field",
      93,
      526,
      "end",
      {
        "shape": "ghost",
        "r": 89,
        "n": 7,
        "aspect": 0.43,
        "drift": -174,
        "ink": "paper",
        "varied": true,
        "fade": true
      }
    ]
  ],
  "hit": [
    [
      "Field",
      0,
      370,
      "end",
      {
        "shape": "cross",
        "r": 0,
        "size": 1.8,
        "tilt": 0.785
      }
    ],
    [
      "Ribbon",
      0,
      346,
      "end",
      {
        "r": 53,
        "width": 6,
        "expand": true,
        "fade": true
      }
    ]
  ],
  "miss": [
    [
      "Ribbon",
      0,
      447,
      "end",
      {
        "r": 44,
        "arc": 0.29,
        "n": 12,
        "turn": 0.25,
        "width": 4
      }
    ],
    [
      "Field",
      0,
      356,
      "end",
      {
        "shape": "bar",
        "size": 2.34,
        "r": 0,
        "tilt": -0.83,
        "ink": "ink"
      }
    ]
  ],
  "damage": [
    [
      "Numeral",
      0,
      702,
      "self",
      {
        "text": "−12"
      }
    ],
    [
      "Field",
      0,
      429,
      "self",
      {
        "shape": "mark",
        "r": 0,
        "size": 1.21,
        "fade": true
      }
    ]
  ],
  "mend": [
    [
      "Numeral",
      0,
      701,
      "self",
      {
        "text": "+8"
      }
    ],
    [
      "Field",
      0,
      677,
      "self",
      {
        "shape": "cross",
        "n": 3,
        "r": 34,
        "size": 0.74,
        "aspect": 0.42,
        "drift": -54,
        "fade": true,
        "stagger": true
      }
    ]
  ],
  "range": [
    [
      "Ribbon",
      0,
      2400,
      "end",
      {
        "width": 4,
        "screen": true
      }
    ]
  ],
  "trap": [
    [
      "Field",
      0,
      323,
      "end",
      {
        "shape": "triangle",
        "r": 0,
        "size": 2.1,
        "pulse": 0.14
      }
    ],
    [
      "Impact",
      322,
      60
    ],
    [
      "Shockwave",
      322,
      302,
      "end",
      {
        "spikes": 12
      }
    ],
    [
      "Field",
      322,
      315,
      "end",
      {
        "shape": "mark",
        "n": 9,
        "face": true,
        "tilt": -1.57,
        "out": true,
        "fade": true
      }
    ]
  ],
  "portal": [
    [
      "Ribbon",
      0,
      1990,
      "start",
      {
        "aspect": 1.51,
        "r": 46,
        "width": 8,
        "dots": true,
        "y": -38
      }
    ],
    [
      "Ribbon",
      0,
      2700,
      "start",
      {
        "aspect": 1.51,
        "r": 37,
        "width": 5,
        "y": -38,
        "n": 4,
        "arc": 1.25,
        "turn": -1
      }
    ],
    [
      "Field",
      0,
      2700,
      "start",
      {
        "shape": "gem",
        "r": 52,
        "aspect": 1.51,
        "y": -38,
        "turn": -1,
        "n": 3
      }
    ],
    [
      "Ribbon",
      0,
      1990,
      "end",
      {
        "aspect": 1.51,
        "r": 46,
        "width": 8,
        "dots": true,
        "y": -38
      }
    ],
    [
      "Ribbon",
      0,
      2700,
      "end",
      {
        "aspect": 1.51,
        "r": 37,
        "width": 5,
        "y": -38,
        "n": 4,
        "arc": 1.25,
        "turn": 1
      }
    ],
    [
      "Field",
      0,
      2700,
      "end",
      {
        "shape": "gem",
        "r": 52,
        "aspect": 1.51,
        "y": -38,
        "turn": 1,
        "n": 3
      }
    ]
  ],
  "ping": [
    [
      "Field",
      0,
      698,
      "end",
      {
        "shape": "pin",
        "r": 0,
        "size": 1.77,
        "y": -32
      }
    ],
    [
      "Ribbon",
      0,
      481,
      "end",
      {
        "r": 93,
        "expand": true,
        "in": true,
        "fade": true,
        "width": 7
      }
    ],
    [
      "Ribbon",
      125,
      481,
      "end",
      {
        "r": 93,
        "expand": true,
        "in": true,
        "fade": true,
        "width": 7
      }
    ],
    [
      "Ribbon",
      250,
      481,
      "end",
      {
        "r": 93,
        "expand": true,
        "in": true,
        "fade": true,
        "width": 7
      }
    ],
    [
      "Field",
      0,
      679,
      "end",
      {
        "shape": "bar",
        "n": 4,
        "face": true,
        "r": 43,
        "size": 0.66
      }
    ]
  ],
  "land": [
    [
      "Ribbon",
      0,
      437,
      "self",
      {
        "r": 118,
        "in": true,
        "expand": true,
        "width": 7
      }
    ],
    [
      "Field",
      214,
      370,
      "self",
      {
        "shape": "mark",
        "r": 42,
        "face": true,
        "n": 4,
        "tilt": 1.57,
        "angle": 0.785
      }
    ],
    [
      "Ribbon",
      311,
      340,
      "self",
      {
        "r": 38,
        "width": 5
      }
    ]
  ],
  "tether": [
    [
      "Link",
      0,
      1020,
      "start:end",
      {
        "shape": "chain",
        "step": 29,
        "size": 1.26,
        "alt": "light",
        "wave": 3
      }
    ],
    [
      "Ribbon",
      0,
      1200,
      "start",
      {
        "r": 22,
        "width": 6
      }
    ],
    [
      "Ribbon",
      0,
      1200,
      "end",
      {
        "r": 22,
        "width": 6
      }
    ]
  ]
} as const
