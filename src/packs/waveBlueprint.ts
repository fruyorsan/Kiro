import type { VineGarlandBlueprint } from "./types";

/**
 * Built-in free theme blueprint for "wave" (TR: Büyük Dalga / EN: Great Wave).
 */
export const WAVE_BLUEPRINT: VineGarlandBlueprint = {
  "mode": "vineGarland",
  "stem": {
    "primary": "#6b3d1c",
    "secondary": "#a2682f",
    "highlight": "#f0bd7a",
    "shadow": "rgba(8,22,44,0.46)",
    "widthPrimary": 2.4,
    "widthSecondary": 1.8,
    "widthHighlight": 0.6,
    "widthShadow": 5
  },
  "leafPalette": [
    "#4f9a46",
    "#68b457",
    "#3f8a3b"
  ],
  "leafEdge": "rgba(72,26,8,0.55)",
  "leafVein": "rgba(255,245,225,0.6)",
  "spacing": {
    "baseGap": 20,
    "randGap": 24,
    "clusterWidth": 8,
    "leafStep": 17
  },
  "ornamentKeep": {
    "free": 1,
    "corner": 0.8,
    "side": 0.46
  },
  "templates": {
    "waveCrest": "<g transform=\"translate({{x}},{{y}}) rotate({{ang}}) scale({{scale}})\"><path d=\"M-2.5,0 C-1.5,-3.8 3.2,-5.4 6.4,-3.2 C8.2,-1.9 7.8,0.4 5.8,0.8 C6.8,-0.8 5.2,-2.2 3.2,-1.6 C1.6,-1.1 0.8,0.2 0,0 Z\" fill=\"#1c4e80\" stroke=\"#e8f4fc\" stroke-width=\"0.48\" stroke-linejoin=\"round\"/><path d=\"M3.8,-3.5 C5.4,-3.8 6.8,-2.8 6.6,-1.4\" fill=\"none\" stroke=\"#ffffff\" stroke-width=\"0.72\" stroke-linecap=\"round\"/></g>"
  },
  "clusterRules": [
    {
      "kind": "template",
      "template": "waveCrest",
      "angMode": "outPlusTiltMult",
      "tiltMult": 0.55,
      "scaleMult": 0.92
    }
  ],
  "stemFoliageRules": [
    {
      "kind": "dot",
      "threshold": 0.45,
      "seedOffset": 613,
      "radiusBase": 0.3,
      "radiusScaleMult": 0.9,
      "template": "<circle cx=\"{{x}}\" cy=\"{{y}}\" r=\"{{r}}\" fill=\"#eef7ff\" stroke=\"#2d6ea8\" stroke-width=\"0.32\" opacity=\"0.88\"/>"
    }
  ]
};
