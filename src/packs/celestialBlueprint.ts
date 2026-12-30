import type { VineGarlandBlueprint } from "./types";

/**
 * S-tier free theme blueprint for "celestial" (TR: Gece Yıldızı / EN: Starlight Nocturne).
 * Deep midnight-indigo vine braided with champagne silver-gold starlight wire,
 * 3-layer celestial botanical leaves, crescent + polar star hero charms,
 * compass-star accents, twinkling constellation orbs, swaying moon drops,
 * corner runners and draped starlight swags.
 */
export const CELESTIAL_BLUEPRINT: VineGarlandBlueprint = {
  mode: "vineGarland",
  defs:
    `<linearGradient id="celRibbon{{uid}}" x1="0%" y1="0%" x2="100%" y2="100%">` +
      `<stop offset="0%" stop-color="#e0e7ff"/>` +
      `<stop offset="50%" stop-color="#818cf8"/>` +
      `<stop offset="100%" stop-color="#312e81"/>` +
    `</linearGradient>` +
    `<linearGradient id="celGold{{uid}}" x1="15%" y1="0%" x2="85%" y2="100%">` +
      `<stop offset="0%" stop-color="#fffbeb"/>` +
      `<stop offset="48%" stop-color="#fde68a"/>` +
      `<stop offset="100%" stop-color="#d97706"/>` +
    `</linearGradient>` +
    `<radialGradient id="celGoldGlow{{uid}}" cx="50%" cy="50%" r="50%">` +
      `<stop offset="0%" stop-color="#fef3c7" stop-opacity="0.62"/>` +
      `<stop offset="48%" stop-color="#fbbf24" stop-opacity="0.22"/>` +
      `<stop offset="100%" stop-color="#6366f1" stop-opacity="0"/>` +
    `</radialGradient>` +
    `<radialGradient id="celSilverGlow{{uid}}" cx="50%" cy="50%" r="50%">` +
      `<stop offset="0%" stop-color="#eef2ff" stop-opacity="0.58"/>` +
      `<stop offset="48%" stop-color="#a5b4fc" stop-opacity="0.24"/>` +
      `<stop offset="100%" stop-color="#4f46e5" stop-opacity="0"/>` +
    `</radialGradient>` +
    `<radialGradient id="celStarCore{{uid}}" cx="38%" cy="32%" r="76%">` +
      `<stop offset="0%" stop-color="#ffffff"/>` +
      `<stop offset="50%" stop-color="#e0e7ff"/>` +
      `<stop offset="100%" stop-color="#818cf8"/>` +
    `</radialGradient>`,
  lightsClass: "celestial-lights",
  stem: {
    primary: "#1e1b4b",
    secondary: "#6366f1",
    highlight: "#e0e7ff",
    shadow: "rgba(9,10,28,0.72)",
    widthPrimary: 2.3,
    widthSecondary: 1.45,
    widthHighlight: 0.62,
    widthShadow: 5.2,
    highlightOpacity: 0.78,
    thirdStrand: {
      freq: 0.088,
      phase: 1.1,
      offTopFlush: 0.42,
      stroke: "#fcd34d",
      width: 0.78,
      opacity: 0.85,
      hiStroke: "#fffbeb",
      hiWidth: 0.3,
      hiOpacity: 0.6,
    },
  },
  leafPalette: ["#312e81", "#4338ca", "#6366f1", "#4f46e5", "#1e1b4b"],
  leafEdge: "rgba(224,231,255,0.58)",
  leafVein: "rgba(254,243,199,0.76)",
  spacing: {
    baseGap: 11,
    randGap: 13,
    clusterWidth: 6.5,
    leafStep: 10.5,
    lush: true,
  },
  ornamentKeep: {
    free: 1,
    corner: 0.9,
    side: 0.68,
  },
  templates: {
    starLeaf:
      `<g transform="translate({{x}},{{y}}) rotate({{ang}}) scale({{scalex}},{{scale}})">` +
        `<path d="M0,0 C2.1,-2.2 5.9,-1.9 9.2,0 C5.9,1.9 2.1,2.2 0,0 Z" fill="{{fill}}" fill-opacity="0.88" stroke="rgba(224,231,255,0.62)" stroke-width="0.34" stroke-linejoin="round"/>` +
        `<path d="M0.6,0 L8.3,0 M2.6,0 L4.5,-1.05 M2.6,0 L4.5,1.05 M5.2,0 L6.6,-0.7 M5.2,0 L6.6,0.7" stroke="rgba(254,243,199,0.76)" stroke-width="0.28" fill="none" stroke-linecap="round"/>` +
        `<circle cx="7.4" cy="0" r="0.48" fill="#fef3c7" opacity="0.85"/>` +
      `</g>`,
    nebulaWisp:
      `<g transform="translate({{x}},{{y}}) rotate({{ang}}) scale({{scalex}},{{scale}})">` +
        `<path d="M-1.2,0 C2.0,-3.9 6.8,-4.1 10.4,-0.9 C7.2,1.1 2.8,0.8 -1.2,0 Z" fill="url(#celRibbon{{uid}})" opacity="0.46"/>` +
        `<path d="M0,0 C2.5,-2.6 6.2,-2.7 9.0,-0.6" fill="none" stroke="#fef3c7" stroke-width="0.52" stroke-linecap="round" opacity="0.82"/>` +
        `<circle cx="6.2" cy="-1.7" r="0.72" fill="#fffbeb" opacity="0.95"/>` +
      `</g>`,
    crescentHero:
      `<g transform="translate({{x}},{{y}}) scale({{scale}})">` +
        `<circle cx="0" cy="0" r="6.8" fill="url(#celGoldGlow{{uid}})"/>` +
        `<path d="M1.2,-4.0 A4.0,4.0 0 1,0 1.2,4.0 A3.0,3.0 0 1,1 1.2,-4.0 Z" fill="url(#celGold{{uid}})" stroke="#fffbeb" stroke-width="0.3" stroke-linejoin="round"/>` +
        `<path d="M2.6,-2.2 L3.0,-1.0 L4.2,-0.6 L3.0,-0.2 L2.6,1.0 L2.2,-0.2 L1.0,-0.6 L2.2,-1.0 Z" fill="#ffffff"/>` +
      `</g>`,
    compassStar:
      `<g transform="translate({{x}},{{y}}) scale({{scale}})">` +
        `<path d="M0,-4.4 L0.88,-0.95 L4.4,0 L0.88,0.95 L0,4.4 L-0.88,0.95 L-4.4,0 L-0.88,-0.95 Z" fill="url(#celGold{{uid}})" stroke="rgba(255,251,235,0.88)" stroke-width="0.28" stroke-linejoin="round"/>` +
        `<circle cx="0" cy="0" r="0.95" fill="#ffffff"/>` +
      `</g>`,
    celStar:
      `<g class="celestial-twinkle" style="animation-delay:-{{delay}}s" transform="translate({{x}},{{y}})">` +
        `<path d="M0,{{rNeg}} Q {{r17}},{{rNeg17}} {{r}},0 Q {{r17}},{{r17}} 0,{{r}} Q {{rNeg17}},{{r17}} {{rNeg}},0 Q {{rNeg17}},{{rNeg17}} 0,{{rNeg}} Z" fill="#fef3c7"/>` +
        `<circle cx="0" cy="0" r="{{r24}}" fill="#ffffff"/>` +
      `</g>`,
    celStarStatic:
      `<g transform="translate({{x}},{{y}})">` +
        `<path d="M0,{{rNeg}} Q {{r17}},{{rNeg17}} {{r}},0 Q {{r17}},{{r17}} 0,{{r}} Q {{rNeg17}},{{r17}} {{rNeg}},0 Q {{rNeg17}},{{rNeg17}} 0,{{rNeg}} Z" fill="#e0e7ff"/>` +
        `<circle cx="0" cy="0" r="{{r24}}" fill="#ffffff"/>` +
      `</g>`,
    twigOpen:
      `<g transform="translate({{x}},{{y}}) rotate({{ang}}) scale({{scale}})">` +
        `<path d="M0,0 Q {{halfLen}},-0.9 {{len}},0.5" fill="none" stroke="#c7d2fe" stroke-width="0.46" stroke-linecap="round" opacity="0.85"/>`,
    orbGold:
      `<g transform="translate({{x}},{{y}}) scale({{scale}})">` +
        `<circle class="celestial-twinkle" style="animation-delay:-{{delay}}s" cx="0" cy="0" r="8.2" fill="url(#celGoldGlow{{uid}})"/>` +
        `<circle cx="0" cy="0" r="1.2" fill="url(#celGold{{uid}})" stroke="#fffbeb" stroke-width="0.26"/>` +
        `<circle cx="-0.3" cy="-0.35" r="0.38" fill="#ffffff"/>` +
      `</g>`,
    orbSilver:
      `<g transform="translate({{x}},{{y}}) scale({{scale}})">` +
        `<circle class="celestial-twinkle" style="animation-delay:-{{delay}}s" cx="0" cy="0" r="8.0" fill="url(#celSilverGlow{{uid}})"/>` +
        `<circle cx="0" cy="0" r="1.15" fill="url(#celStarCore{{uid}})" stroke="#eef2ff" stroke-width="0.26"/>` +
        `<circle cx="-0.3" cy="-0.35" r="0.35" fill="#ffffff"/>` +
      `</g>`,
    moonDropGold:
      `<g transform="translate({{x}},{{y}})">` +
        `<path d="M0,0 L0,{{drop}}" stroke="rgba(253,230,138,0.62)" stroke-width="0.42"/>` +
        `<g transform="translate(0,{{drop}})">` +
          `<g class="celestial-sway" style="animation-delay:-{{delay}}s">` +
            `<g transform="scale({{scale}})">` +
              `<circle cx="0" cy="1.2" r="8.6" fill="url(#celGoldGlow{{uid}})"/>` +
              `<path d="M1.1,-3.6 A3.6,3.6 0 1,0 1.1,3.6 A2.65,2.65 0 1,1 1.1,-3.6 Z" fill="url(#celGold{{uid}})" stroke="#fffbeb" stroke-width="0.28"/>` +
            `</g>` +
          `</g>` +
        `</g>` +
      `</g>`,
    starDropSilver:
      `<g transform="translate({{x}},{{y}})">` +
        `<path d="M0,0 L0,{{drop}}" stroke="rgba(199,210,254,0.62)" stroke-width="0.42"/>` +
        `<g transform="translate(0,{{drop}})">` +
          `<g class="celestial-sway" style="animation-delay:-{{delay}}s">` +
            `<g transform="scale({{scale}})">` +
              `<circle cx="0" cy="1.2" r="8.4" fill="url(#celSilverGlow{{uid}})"/>` +
              `<path d="M0,-3.8 L0.85,-0.9 L3.8,0 L0.85,0.9 L0,3.8 L-0.85,0.9 L-3.8,0 L-0.85,-0.9 Z" fill="url(#celStarCore{{uid}})" stroke="#ffffff" stroke-width="0.28"/>` +
              `<circle cx="0" cy="0" r="0.85" fill="#ffffff"/>` +
            `</g>` +
          `</g>` +
        `</g>` +
      `</g>`,
    runnerStem:
      `<path d="{{d}}" fill="none" stroke="#312e81" stroke-width="1.05" stroke-linecap="round"/>` +
      `<path d="{{d}}" fill="none" stroke="#fde68a" stroke-width="0.34" stroke-linecap="round" opacity="0.68"/>`,
    runnerHook:
      `<path d="{{d}}" fill="none" stroke="#a5b4fc" stroke-width="0.62" stroke-linecap="round"/>`,
    swagStem:
      `<path d="{{d}}" fill="none" stroke="#4f46e5" stroke-width="0.95" stroke-linecap="round" opacity="0.9"/>` +
      `<path d="{{d}}" fill="none" stroke="#fef3c7" stroke-width="0.32" stroke-linecap="round" opacity="0.64"/>`,
  },
  clusterRules: [
    {
      kind: "template",
      pickZeroOnly: true,
      seedOffset: 71,
      threshold: 0.66,
      template: "crescentHero",
      angMode: "zero",
      scaleMult: 0.92,
      children: [
        {
          template: "starLeaf",
          offsetMode: "same",
          scaleMult: 0.82,
          angMode: "outTilt",
          tiltMult: 1.1,
        },
        {
          template: "celStar",
          offsetMode: "normal",
          normalPush: 4.8,
          scaleMult: 0.95,
          angMode: "zero",
          delaySeedOffset: 83,
          delayMult: 4,
        },
      ],
    },
    {
      kind: "spray",
      seedOffset: 79,
      threshold: 0.56,
      minCount: 3,
      countSpan: 3,
      countSeedOffset: 89,
      baseLen: 5.2,
      stepLen: 1.5,
      twigTemplate: "twigOpen",
      leafTemplate: "starLeaf",
      leafColors: ["#312e81", "#4338ca", "#6366f1", "#4f46e5"],
      tipTemplate: "celStarStatic",
    },
    {
      kind: "template",
      seedOffset: 59,
      threshold: 0.46,
      template: "compassStar",
      angMode: "zero",
      scaleMult: 0.86,
      children: [
        {
          template: "nebulaWisp",
          offsetMode: "same",
          scaleMult: 0.9,
          angMode: "outTilt",
          tiltMult: 0.35,
        },
      ],
    },
    {
      kind: "template",
      template: "starLeaf",
      angMode: "outTilt",
      scaleMult: 1.0,
      mirrorSign: true,
      children: [
        {
          template: "starLeaf",
          offsetMode: "same",
          scaleMult: 0.78,
          angMode: "mirrorTilt",
          tiltMult: 0.76,
          mirrorOpp: true,
        },
        {
          template: "celStar",
          offsetMode: "normal",
          normalPush: 5.0,
          scaleMult: 0.92,
          angMode: "zero",
          delaySeedOffset: 83,
          delayMult: 4,
        },
      ],
    },
  ],
  stemFoliageRules: [
    {
      kind: "layeredLeaves",
      baseTemplate:
        `<g transform="translate({{x}},{{y}}) rotate({{ang}}) scale({{scalex}},{{scale}})">` +
          `<path d="M-1.2,0 C2.0,-3.9 6.8,-4.1 10.4,-0.9 C7.2,1.1 2.8,0.8 -1.2,0 Z" fill="url(#celRibbon{{uid}})" opacity="0.38"/>` +
          `<path d="M0,0 C2.5,-2.6 6.2,-2.7 9.0,-0.6" fill="none" stroke="#fef3c7" stroke-width="0.5" stroke-linecap="round" opacity="0.78"/>` +
        `</g>`,
      baseThreshold: 0.52,
      leaves: [
        {
          template:
            `<g transform="translate({{x}},{{y}}) rotate({{ang}}) scale({{scalex}},{{scale}})">` +
              `<path d="M0,0 C2.1,-2.2 5.9,-1.9 9.2,0 C5.9,1.9 2.1,2.2 0,0 Z" fill="{{fill}}" fill-opacity="0.88" stroke="rgba(224,231,255,0.62)" stroke-width="0.34" stroke-linejoin="round"/>` +
              `<path d="M0.6,0 L8.3,0 M2.6,0 L4.5,-1.05 M2.6,0 L4.5,1.05" stroke="rgba(254,243,199,0.75)" stroke-width="0.28" fill="none" stroke-linecap="round"/>` +
            `</g>`,
          sideMode: "side",
          angOffsetBase: 40,
          angOffsetRand: 22,
          angOffsetSeed: 611,
          scaleBase: 0.94,
          scaleAdd: 0,
          shadeOffset: 0,
        },
        {
          template:
            `<g transform="translate({{x}},{{y}}) rotate({{ang}}) scale({{scalex}},{{scale}})">` +
              `<path d="M0,0 C2.1,-2.2 5.9,-1.9 9.2,0 C5.9,1.9 2.1,2.2 0,0 Z" fill="{{fill}}" fill-opacity="0.86" stroke="rgba(224,231,255,0.58)" stroke-width="0.34" stroke-linejoin="round"/>` +
              `<path d="M0.6,0 L8.2,0 M2.6,0 L4.5,-1.0 M2.6,0 L4.5,1.0" stroke="rgba(254,243,199,0.72)" stroke-width="0.26" fill="none" stroke-linecap="round"/>` +
            `</g>`,
          sideMode: "negSide",
          angOffsetBase: 30,
          angOffsetRand: 18,
          angOffsetSeed: 617,
          scaleBase: 0.76,
          scaleAdd: 0,
          shadeOffset: 2,
          threshold: 0.4,
          thresholdSeed: 619,
        },
        {
          template:
            `<g transform="translate({{x}},{{y}}) rotate({{ang}}) scale({{scalex}},{{scale}})">` +
              `<path d="M0,0 C2.0,-2.0 5.8,-1.8 9.0,0 C5.8,1.8 2.0,2.0 0,0 Z" fill="{{fill}}" fill-opacity="0.78" stroke="rgba(253,230,138,0.52)" stroke-width="0.32" stroke-linejoin="round"/>` +
              `<path d="M0.6,0 L8.0,0" stroke="rgba(255,251,235,0.7)" stroke-width="0.26" fill="none" stroke-linecap="round"/>` +
            `</g>`,
          sideMode: "inwardNegSide",
          angOffsetBase: 18,
          angOffsetRand: 22,
          angOffsetSeed: 637,
          scaleBase: 0.74,
          scaleAdd: 0,
          shadeOffset: 3,
          threshold: 0.36,
          thresholdSeed: 631,
          skipTopFlush: true,
          inwardDepthBase: 2.0,
          inwardDepthRand: 1.6,
        },
      ],
    },
  ],
  animatedPasses: [
    {
      kind: "scatterLights",
      inLightsGroup: true,
      countDiv: 38,
      minCount: 6,
      maxCount: 36,
      dropBase: 1.5,
      dropRand: 2.8,
      scaleBase: 0.68,
      scaleRand: 0.44,
      altThreshold: 0.5,
      altSeedOffset: 703,
      delayMult: 4.5,
      seedBase: 701,
      template: "orbGold",
      templateAlt: "orbSilver",
    },
    {
      kind: "hangingBaubles",
      inLightsGroup: true,
      countDiv: 175,
      minCount: 1,
      maxCount: 7,
      dropBase: 4,
      dropTopFlushMax: 22,
      dropRatio: 0.3,
      dropMin: 9,
      scaleBase: 0.72,
      scaleRand: 0.28,
      goldThreshold: 0.5,
      delayMult: 5,
      seedBase: 721,
      template: "moonDropGold",
      templateAlt: "starDropSilver",
    },
    {
      kind: "runners",
      positions: [0.045, 0.955],
      lenRatio: 0.26,
      lenMin: 8,
      lenMax: 20,
      lenRand: 4,
      stemTemplate: "runnerStem",
      hookTemplate: "runnerHook",
      leafTemplate: "starLeaf",
      leafStops: [0.16, 0.34, 0.52, 0.7, 0.87],
      leafColorA: "#4338ca",
      leafColorB: "#6366f1",
      tipTemplate: "compassStar",
      tipScale: 0.62,
    },
    {
      kind: "swags",
      spansCompact: [[0.3, 0.66]],
      spansNotch: [[0.13, 0.42], [0.58, 0.87]],
      spansDock: [[0.04, 0.2], [0.8, 0.96]],
      dropTopFlushRatio: 0.42,
      dropTopFlushMin: 14,
      dropTopFlushMax: 28,
      dropDockRatio: 0.24,
      dropDockMin: 8,
      dropDockMax: 15,
      stemTemplate: "swagStem",
      leafStepDiv: 8,
      leafMin: 8,
      leafMax: 18,
      leafTemplate: "starLeaf",
      leafAlternatingMode: "doubleSide",
      leafColors: ["#312e81", "#4338ca", "#6366f1"],
      innerLeafScale: 0.76,
      innerLeafColor: "#818cf8",
      endAccentTemplate: "nebulaWisp",
      endClusterTemplate: "crescentHero",
      lowPointTemplate: "starDropSilver",
      lowPointInLightsGroup: true,
    },
  ],
};
