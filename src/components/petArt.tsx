import type { SeasonEffect } from "../season";

/**
 * High-craft SVG pets that roam the top ridge of the dock for each theme.
 *
 * They live in their own module because the follower window
 * (`src/Pet.tsx`) draws the very same art while the pet rides beside the
 * cursor, and both windows must never drift apart.
 */
export function renderThemePetSvg(season: SeasonEffect | null): React.ReactNode {
  switch (season) {
    case "snow":
      return (
        <svg viewBox="0 0 34 33" width="30" height="29" fill="none">
          <defs>
            <radialGradient id="petSnowBall" cx="36%" cy="24%" r="78%">
              <stop offset="0%" stopColor="#ffffff"/>
              <stop offset="58%" stopColor="#f2f7ff"/>
              <stop offset="100%" stopColor="#c3d4ec"/>
            </radialGradient>
            <linearGradient id="petSnowScarf" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ff8f8f"/>
              <stop offset="100%" stopColor="#c8393f"/>
            </linearGradient>
          </defs>

          <ellipse cx="17" cy="31.4" rx="9.4" ry="1.7" fill="rgba(12,22,40,0.34)"/>

          <circle cx="17" cy="26.2" r="6.0" fill="url(#petSnowBall)" stroke="#a9bcd8" strokeWidth="0.8"/>
          <circle cx="17" cy="18.4" r="4.7" fill="url(#petSnowBall)" stroke="#a9bcd8" strokeWidth="0.8"/>
          <circle cx="17" cy="11.4" r="4.1" fill="url(#petSnowBall)" stroke="#a9bcd8" strokeWidth="0.8"/>

          <ellipse cx="15.2" cy="24.3" rx="2.2" ry="1.3" fill="rgba(255,255,255,0.85)"/>
          <ellipse cx="14.9" cy="9.4" rx="1.4" ry="0.85" fill="rgba(255,255,255,0.9)"/>

          <path d="M12.5,15.0 Q17,17.4 21.5,15.0 L21.2,16.8 Q17,19.0 12.8,16.8 Z" fill="url(#petSnowScarf)" stroke="#9c2830" strokeWidth="0.6"/>
          <path d="M20.6,16.4 L22.2,21.0 L20.2,21.4 L19.2,17.0 Z" fill="url(#petSnowScarf)" stroke="#9c2830" strokeWidth="0.6"/>

          <path d="M12.4,8.0 Q17,6.0 21.6,8.0 L21.2,5.4 Q17,3.4 12.8,5.4 Z" fill="#2b2f3d" stroke="#151821" strokeWidth="0.7"/>
          <path d="M14.0,5.6 Q17,4.2 20.0,5.6 L19.6,2.6 Q17,1.4 14.4,2.6 Z" fill="#3a4054" stroke="#151821" strokeWidth="0.7"/>

          <circle cx="15.3" cy="10.6" r="0.78" fill="#1b1d24"/>
          <circle cx="18.7" cy="10.6" r="0.78" fill="#1b1d24"/>
          <circle cx="15.05" cy="10.3" r="0.24" fill="#fff"/>
          <circle cx="18.45" cy="10.3" r="0.24" fill="#fff"/>
          <path d="M17,11.5 L20.6,12.4 L17,13.0 Z" fill="#ff9a3c" stroke="#c96a1c" strokeWidth="0.45" strokeLinejoin="round"/>
          <path d="M15.4,13.0 Q16.1,13.9 16.9,13.2 M18.6,13.0 Q17.9,13.9 17.1,13.2" stroke="#7c8aa0" strokeWidth="0.5" strokeLinecap="round"/>

          <circle cx="17" cy="18.6" r="0.72" fill="#2b2f3d"/>
          <circle cx="17" cy="21.2" r="0.72" fill="#2b2f3d"/>
        </svg>
      );
    case "wave":
      return (
        <svg viewBox="0 0 30 22" width="26" height="19" fill="none">
          <defs>
            <radialGradient id="petCrabBody" cx="38%" cy="30%" r="65%">
              <stop offset="0%" stopColor="#ff8866"/>
              <stop offset="55%" stopColor="#e04324"/>
              <stop offset="100%" stopColor="#821b09"/>
            </radialGradient>
          </defs>
          <path className="pet-legs" d="M8.5,14 L4,17 L3,19.5 M9.5,15.5 L5.5,19 M21.5,14 L26,17 L27,19.5 M20.5,15.5 L24.5,19" stroke="#b02c15" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
          <g className="pet-claw-l">
            <path d="M8.5,11 C5,7.5 3.5,4 6,2 C7.8,3.8 7.5,6.5 9.5,8" fill="url(#petCrabBody)" stroke="#751707" strokeWidth="0.85" strokeLinecap="round"/>
          </g>
          <g className="pet-claw-r">
            <path d="M21.5,11 C25,7.5 26.5,4 24,2 C22.2,3.8 22.5,6.5 20.5,8" fill="url(#petCrabBody)" stroke="#751707" strokeWidth="0.85" strokeLinecap="round"/>
          </g>
          <ellipse cx="15" cy="13" rx="7.2" ry="5.0" fill="url(#petCrabBody)" stroke="#751707" strokeWidth="0.95"/>
          <ellipse cx="13.2" cy="10.8" rx="3.0" ry="1.25" fill="rgba(255,230,215,0.48)"/>
          <line x1="12.2" y1="8.6" x2="11.6" y2="5.8" stroke="#751707" strokeWidth="1.2" strokeLinecap="round"/>
          <line x1="17.8" y1="8.6" x2="18.4" y2="5.8" stroke="#751707" strokeWidth="1.2" strokeLinecap="round"/>
          <g className="pet-eye">
            <circle cx="11.6" cy="5.4" r="1.35" fill="#111"/><circle cx="18.4" cy="5.4" r="1.35" fill="#111"/>
            <circle cx="11.1" cy="5.0" r="0.45" fill="#fff"/><circle cx="17.9" cy="5.0" r="0.45" fill="#fff"/>
          </g>
        </svg>
      );
    case "rain":
      return (
        <svg viewBox="0 0 28 22" width="25" height="19" fill="none">
          <defs>
            <radialGradient id="petFrogBody" cx="35%" cy="28%" r="70%">
              <stop offset="0%" stopColor="#80f28b"/>
              <stop offset="55%" stopColor="#35b346"/>
              <stop offset="100%" stopColor="#145920"/>
            </radialGradient>
          </defs>
          <path d="M7.5,16 C4.5,16.5 3.5,19.5 6.5,19.8 M20.5,16 C23.5,16.5 24.5,19.5 21.5,19.8" stroke="#145920" strokeWidth="1.7" strokeLinecap="round"/>
          <ellipse cx="14" cy="14.5" rx="7.6" ry="5.0" fill="url(#petFrogBody)" stroke="#145920" strokeWidth="0.95"/>
          <ellipse className="pet-breathe" cx="14" cy="15.5" rx="4.8" ry="2.9" fill="#c2fad0"/>
          <circle cx="10" cy="9" r="2.9" fill="url(#petFrogBody)" stroke="#145920" strokeWidth="0.9"/>
          <circle cx="18" cy="9" r="2.9" fill="url(#petFrogBody)" stroke="#145920" strokeWidth="0.9"/>
          <g className="pet-eye">
            <circle cx="10" cy="8.9" r="1.35" fill="#111"/><circle cx="18" cy="8.9" r="1.35" fill="#111"/>
            <circle cx="9.5" cy="8.4" r="0.5" fill="#fff"/><circle cx="17.5" cy="8.4" r="0.5" fill="#fff"/>
          </g>
          <ellipse cx="8.2" cy="12.5" rx="1.2" ry="0.65" fill="rgba(255,140,160,0.45)"/>
          <ellipse cx="19.8" cy="12.5" rx="1.2" ry="0.65" fill="rgba(255,140,160,0.45)"/>
          <path d="M11.6,12.8 Q14,14.3 16.4,12.8" stroke="#145920" strokeWidth="0.85" strokeLinecap="round"/>
          <path className="pet-tongue" d="M14,13.2 Q19.5,11.5 23.8,9.2" stroke="#ff5e8a" strokeWidth="1.9" strokeLinecap="round"/>
          <circle className="pet-tongue" cx="23.8" cy="9.2" r="1.4" fill="#ff5e8a"/>
        </svg>
      );
    case "leaves":
      return (
        <svg viewBox="0 0 30 26" width="28" height="24" fill="none">
          <defs>
            <radialGradient id="petCatFur" cx="34%" cy="22%" r="80%">
              <stop offset="0%" stopColor="#4a4354"/>
              <stop offset="46%" stopColor="#241f2b"/>
              <stop offset="100%" stopColor="#09080c"/>
            </radialGradient>
            <radialGradient id="petCatHeadFur" cx="34%" cy="20%" r="78%">
              <stop offset="0%" stopColor="#544c5f"/>
              <stop offset="50%" stopColor="#282231"/>
              <stop offset="100%" stopColor="#0b0910"/>
            </radialGradient>
            <linearGradient id="petCatTailFur" x1="0.1" y1="0.9" x2="0.9" y2="0.1">
              <stop offset="0%" stopColor="#332c3d"/>
              <stop offset="55%" stopColor="#1a1621"/>
              <stop offset="100%" stopColor="#07060a"/>
            </linearGradient>
            <radialGradient id="petCatEye" cx="42%" cy="30%" r="72%">
              <stop offset="0%" stopColor="#ddffa2"/>
              <stop offset="52%" stopColor="#8fd94f"/>
              <stop offset="100%" stopColor="#3a7318"/>
            </radialGradient>
          </defs>

          <ellipse cx="14.6" cy="24.7" rx="9.2" ry="1.7" fill="rgba(0,0,0,0.45)"/>

          {/* Tail sits behind the body and swishes from its base. */}
          <g className="pet-tail">
            <path d="M20.2,22.4 C25.9,22.7 29.0,19.2 27.7,14.9 C26.8,11.6 23.8,10.5 22.6,12.4 C21.6,13.9 23.2,15.3 24.5,14.3" stroke="url(#petCatTailFur)" strokeWidth="3.15" strokeLinecap="round"/>
            <path d="M25.4,11.8 C27.3,13.2 28.0,16.1 27.4,18.4" stroke="rgba(200,186,220,0.22)" strokeWidth="0.8" strokeLinecap="round"/>
          </g>

          {/* Body, chest fur and front paws. */}
          <ellipse className="pet-breathe" cx="13.8" cy="18.9" rx="7.5" ry="5.9" fill="url(#petCatFur)" stroke="#060509" strokeWidth="0.85"/>
          <path d="M14.1,15.5 C11.7,16.5 10.6,18.7 11.3,21.2 C12.5,22.5 14.5,22.8 15.8,21.7 C16.7,19.4 16.0,16.6 14.1,15.5 Z" fill="rgba(155,142,175,0.16)"/>
          <ellipse cx="10.6" cy="22.3" rx="1.95" ry="1.5" fill="#241f2b" stroke="#060509" strokeWidth="0.6"/>
          <ellipse cx="16.7" cy="22.4" rx="1.95" ry="1.5" fill="#241f2b" stroke="#060509" strokeWidth="0.6"/>
          <path d="M9.6,22.5 L9.4,23.2 M10.6,22.6 L10.5,23.3 M11.6,22.5 L11.5,23.2" stroke="rgba(205,195,220,0.26)" strokeWidth="0.4" strokeLinecap="round"/>

          {/* Ears, then the head over them. */}
          <path d="M9.6,9.7 L8.1,3.0 L13.3,6.6 Z" fill="url(#petCatHeadFur)" stroke="#060509" strokeWidth="0.85" strokeLinejoin="round"/>
          <path d="M19.5,9.5 L21.2,2.8 L16.0,6.5 Z" fill="url(#petCatHeadFur)" stroke="#060509" strokeWidth="0.85" strokeLinejoin="round"/>
          <path d="M10.4,8.6 L9.6,4.8 L12.3,6.9 Z" fill="#c98aa8"/>
          <path d="M18.7,8.5 L19.6,4.6 L16.8,6.8 Z" fill="#c98aa8"/>
          <ellipse cx="14.5" cy="11.6" rx="6.4" ry="5.7" fill="url(#petCatHeadFur)" stroke="#060509" strokeWidth="0.85"/>
          <path d="M10.1,9.6 C11.4,7.1 13.6,6.2 15.7,6.7" stroke="rgba(216,204,234,0.3)" strokeWidth="0.9" strokeLinecap="round"/>

          {/* Eyes: big, green, feline. */}
          <g className="pet-eye">
            <ellipse cx="12.1" cy="11.3" rx="1.55" ry="1.8" fill="url(#petCatEye)" stroke="#1a1408" strokeWidth="0.35"/>
            <ellipse cx="16.9" cy="11.3" rx="1.55" ry="1.8" fill="url(#petCatEye)" stroke="#1a1408" strokeWidth="0.35"/>
            <ellipse cx="12.1" cy="11.3" rx="0.44" ry="1.55" fill="#0d1207"/>
            <ellipse cx="16.9" cy="11.3" rx="0.44" ry="1.55" fill="#0d1207"/>
            <circle cx="11.58" cy="10.55" r="0.4" fill="#fff"/>
            <circle cx="16.38" cy="10.55" r="0.4" fill="#fff"/>
          </g>

          {/* Muzzle, nose, mouth, whiskers. */}
          <ellipse cx="14.5" cy="14.2" rx="3.1" ry="2.3" fill="rgba(180,164,196,0.14)"/>
          <path d="M13.4,13.5 L15.6,13.5 L14.5,14.5 Z" fill="#e78aa6"/>
          <path d="M14.5,14.5 L14.5,15.1" stroke="#6b5a70" strokeWidth="0.5" strokeLinecap="round"/>
          <path d="M14.5,15.1 Q13.5,16.0 12.7,15.3 M14.5,15.1 Q15.5,16.0 16.3,15.3" stroke="#6b5a70" strokeWidth="0.5" strokeLinecap="round"/>
          <path d="M9.9,12.4 L6.1,11.5 M9.9,13.5 L6.1,13.9 M19.1,12.4 L22.9,11.5 M19.1,13.5 L22.9,13.9" stroke="rgba(226,218,240,0.6)" strokeWidth="0.45" strokeLinecap="round"/>
          <ellipse cx="10.2" cy="13.4" rx="1.15" ry="0.6" fill="rgba(220,120,150,0.22)"/>
          <ellipse cx="18.8" cy="13.4" rx="1.15" ry="0.6" fill="rgba(220,120,150,0.22)"/>
        </svg>
      );
    case "blossom":
      return (
        <svg viewBox="0 0 30 28" width="27" height="25" fill="none">
          <defs>
            <radialGradient id="petRabbitFur" cx="36%" cy="22%" r="78%">
              <stop offset="0%" stopColor="#ffffff"/>
              <stop offset="52%" stopColor="#f7f3f8"/>
              <stop offset="100%" stopColor="#d8d1e0"/>
            </radialGradient>
            <linearGradient id="petRabbitEarInner" x1="0.5" y1="0" x2="0.5" y2="1">
              <stop offset="0%" stopColor="#ffdbe9"/>
              <stop offset="70%" stopColor="#f6b7ce"/>
              <stop offset="100%" stopColor="#e296b6"/>
            </linearGradient>
          </defs>

          <ellipse cx="14.6" cy="26.3" rx="8.6" ry="1.6" fill="rgba(0,0,0,0.4)"/>

          {/* Cotton tail tucked behind the haunch. */}
          <circle cx="7.0" cy="20.2" r="2.9" fill="#ffffff" stroke="#d5cddf" strokeWidth="0.8"/>
          <circle cx="6.4" cy="19.6" r="1.15" fill="#fdfbfe"/>

          {/* Body and the big hind foot rabbits sit on. */}
          <ellipse className="pet-breathe" cx="14.6" cy="20.0" rx="7.0" ry="5.7" fill="url(#petRabbitFur)" stroke="#d2c9dc" strokeWidth="0.85"/>
          <ellipse cx="18.0" cy="21.4" rx="4.3" ry="3.5" fill="#fbf8fd" stroke="#d7cfe0" strokeWidth="0.6"/>
          <ellipse cx="17.3" cy="24.3" rx="2.9" ry="1.55" fill="#ffffff" stroke="#d2c9dc" strokeWidth="0.7"/>
          <path d="M15.4,24.3 L15.1,24.9 M16.5,24.6 L16.3,25.1 M17.6,24.6 L17.5,25.1" stroke="rgba(188,172,204,0.5)" strokeWidth="0.4" strokeLinecap="round"/>

          {/* Ears with a soft inner gradient. */}
          <g className="pet-ear-l">
            <path d="M11.6,12.2 C10.2,7.4 9.4,2.6 11.9,2.3 C14.3,2.0 14.1,7.0 13.9,11.8 Z" fill="url(#petRabbitFur)" stroke="#d2c9dc" strokeWidth="0.85"/>
            <path d="M11.9,10.4 C11.3,7.0 11.2,4.4 12.1,4.3 C13.0,4.2 12.9,6.9 12.8,10.2 Z" fill="url(#petRabbitEarInner)"/>
          </g>
          <g className="pet-ear-r">
            <path d="M17.4,12.2 C18.8,7.4 19.6,2.6 17.1,2.3 C14.7,2.0 14.9,7.0 15.1,11.8 Z" fill="url(#petRabbitFur)" stroke="#d2c9dc" strokeWidth="0.85"/>
            <path d="M17.1,10.4 C17.7,7.0 17.8,4.4 16.9,4.3 C16.0,4.2 16.1,6.9 16.2,10.2 Z" fill="url(#petRabbitEarInner)"/>
          </g>

          {/* Head. */}
          <ellipse cx="14.6" cy="14.4" rx="6.1" ry="5.4" fill="url(#petRabbitFur)" stroke="#d2c9dc" strokeWidth="0.85"/>
          <path d="M10.6,11.4 C11.8,9.3 13.7,8.7 15.5,9.0" stroke="rgba(255,255,255,0.95)" strokeWidth="0.95" strokeLinecap="round"/>

          {/* Eyes. */}
          <g className="pet-eye">
            <ellipse cx="12.2" cy="14.1" rx="1.05" ry="1.3" fill="#2b2230"/>
            <ellipse cx="17.0" cy="14.1" rx="1.05" ry="1.3" fill="#2b2230"/>
            <circle cx="11.84" cy="13.62" r="0.38" fill="#fff"/>
            <circle cx="16.64" cy="13.62" r="0.38" fill="#fff"/>
          </g>

          {/* Blush, nose, mouth and the little front teeth. */}
          <ellipse cx="10.1" cy="16.1" rx="1.3" ry="0.72" fill="rgba(255,150,185,0.4)"/>
          <ellipse cx="19.1" cy="16.1" rx="1.3" ry="0.72" fill="rgba(255,150,185,0.4)"/>
          <path d="M13.7,15.7 L15.5,15.7 L14.6,16.7 Z" fill="#f0729a"/>
          <path d="M14.6,16.7 L14.6,17.3" stroke="#c395ae" strokeWidth="0.5" strokeLinecap="round"/>
          <path d="M14.6,17.3 Q13.6,18.1 12.8,17.4 M14.6,17.3 Q15.6,18.1 16.4,17.4" stroke="#c395ae" strokeWidth="0.5" strokeLinecap="round"/>
          <rect x="13.82" y="17.32" width="1.56" height="1.1" rx="0.3" fill="#fff" stroke="#ddd4e4" strokeWidth="0.3"/>
          <path d="M10.4,15.9 L7.0,15.2 M10.4,16.9 L7.0,17.3 M18.8,15.9 L22.2,15.2 M18.8,16.9 L22.2,17.3" stroke="rgba(210,196,224,0.85)" strokeWidth="0.45" strokeLinecap="round"/>

          {/* Front paws. */}
          <ellipse cx="11.5" cy="23.4" rx="1.6" ry="1.1" fill="#ffffff" stroke="#d7cfe0" strokeWidth="0.55"/>
          <ellipse cx="14.3" cy="23.6" rx="1.6" ry="1.1" fill="#ffffff" stroke="#d7cfe0" strokeWidth="0.55"/>
        </svg>
      );
case "venom":
      return (
        <svg viewBox="0 0 30 22" width="26" height="19" fill="none">
          <defs>
            <radialGradient id="petSpiderBody" cx="35%" cy="28%" r="70%">
              <stop offset="0%" stopColor="#262c34"/>
              <stop offset="45%" stopColor="#0a0c10"/>
              <stop offset="100%" stopColor="#020304"/>
            </radialGradient>
          </defs>
          <path className="pet-web-thread" d="M15,8 L15,-22" stroke="rgba(225,238,248,0.68)" strokeWidth="0.9" strokeLinecap="round"/>
          <path className="pet-legs" d="M10.5,11.5 L5,7.2 L2.8,11.5 M10.5,13.2 L4,13.2 L2.2,17 M11,14.8 L6,18.5 L4.8,20.5 M19.5,11.5 L25,7.2 L27.2,11.5 M19.5,13.2 L26,13.2 L27.8,17 M19,14.8 L24,18.5 L25.2,20.5" stroke="#050709" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round"/>
          <ellipse cx="15" cy="13" rx="5.0" ry="4.2" fill="url(#petSpiderBody)" stroke="rgba(225,238,248,0.68)" strokeWidth="0.8"/>
          <ellipse cx="13.8" cy="11.4" rx="1.8" ry="0.9" fill="rgba(235,245,255,0.32)"/>
          <circle cx="15" cy="8.6" r="2.8" fill="url(#petSpiderBody)" stroke="rgba(225,238,248,0.58)" strokeWidth="0.7"/>
          <path d="M13.0,8.1 L14.4,9.0 L13.2,9.5 Z M17.0,8.1 L15.6,9.0 L16.8,9.5 Z" fill="#f5f9ff"/>
        </svg>
      );
    case "bordeaux":
      return (
        <svg viewBox="0 0 30 24" width="25" height="20" fill="none">
          <defs>
            <radialGradient id="petRavenBody" cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#3b0c18"/>
              <stop offset="55%" stopColor="#140308"/>
              <stop offset="100%" stopColor="#050102"/>
            </radialGradient>
          </defs>
          <path d="M6,16.5 C7.2,9.5 12.8,5.2 18.2,6.8 C21.2,7.8 22.4,11.8 20.2,16.2 L9.5,18.2 L4.5,20.2 Z" fill="url(#petRavenBody)" stroke="#a31c38" strokeWidth="0.9"/>
          <path className="pet-wing-l" d="M9.5,11.5 C12.5,10.2 16.5,11.8 17.5,15.5 C14.5,16.5 11,15.8 9.5,11.5 Z" fill="#290610" stroke="rgba(215,60,92,0.55)" strokeWidth="0.65"/>
          <path d="M20.2,8.4 L26.5,10.2 L20.8,11.8 Z" fill="#2e0812" stroke="#d43554" strokeWidth="0.75"/>
          <g className="pet-eye">
            <circle cx="19.0" cy="9.0" r="1.2" fill="#ff3358"/>
            <circle cx="18.6" cy="8.6" r="0.4" fill="#fff"/>
          </g>
          <path d="M12.8,18 L12.2,21.2 M16.2,18 L16.8,21.2" stroke="#6b1224" strokeWidth="1.4" strokeLinecap="round"/>
        </svg>
      );
    case "tentacle":
      return (
        <svg viewBox="0 0 28 24" width="24" height="20" fill="none">
          <defs>
            <radialGradient id="petOctoHead" cx="36%" cy="28%" r="70%">
              <stop offset="0%" stopColor="#46286b"/>
              <stop offset="55%" stopColor="#1c0f2e"/>
              <stop offset="100%" stopColor="#090412"/>
            </radialGradient>
          </defs>
          <g className="pet-sway">
            <path d="M8.5,16.5 Q6,20.2 4,19 M11.2,17 Q10,21 8.5,20.5 M14,17.2 Q14,21.2 15.8,20.5 M17.5,17 Q19.5,21 22.5,19.2" stroke="#180c29" strokeWidth="2.2" strokeLinecap="round"/>
            <path d="M8.5,16.5 Q6,20.2 4,19 M17.5,17 Q19.5,21 22.5,19.2" stroke="rgba(215,185,245,0.55)" strokeWidth="0.65" strokeLinecap="round"/>
          </g>
          <path d="M7.5,14 C7.5,6.2 20.5,6.2 20.5,14 C20.5,16.2 18.2,17.2 14,17.2 C9.8,17.2 7.5,16.2 7.5,14 Z" fill="url(#petOctoHead)" stroke="rgba(215,185,245,0.68)" strokeWidth="0.9"/>
          <ellipse cx="11.5" cy="9.5" rx="2.2" ry="1.0" fill="rgba(235,215,255,0.32)"/>
          <g className="pet-eye">
            <circle cx="11.2" cy="12.4" r="1.45" fill="#f0e2ff"/><circle cx="16.8" cy="12.4" r="1.45" fill="#f0e2ff"/>
            <circle cx="11.4" cy="12.4" r="0.7" fill="#09040f"/><circle cx="17.0" cy="12.4" r="0.7" fill="#09040f"/>
          </g>
        </svg>
      );
    case "eclipse":
      return (
        <svg viewBox="0 0 26 24" width="23" height="21" fill="none">
          <defs>
            <radialGradient id="petOwlBody" cx="38%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#2e3547"/>
              <stop offset="60%" stopColor="#12151f"/>
              <stop offset="100%" stopColor="#06080d"/>
            </radialGradient>
          </defs>
          <path d="M7.5,7.5 L5.8,4.2 L10.2,6.2 L15.8,6.2 L20.2,4.2 L18.5,7.5 C20.5,9.8 20.8,16.2 18,19 C15.8,20.8 10.2,20.8 8,19 C5.2,16.2 5.5,9.8 7.5,7.5 Z" fill="url(#petOwlBody)" stroke="#c4d6f2" strokeWidth="0.9"/>
          <path className="pet-wing-l" d="M6.5,12 C5.2,14.2 5.8,17 7.8,18.2" stroke="#9eb6de" strokeWidth="0.9" strokeLinecap="round"/>
          <path className="pet-wing-r" d="M19.5,12 C20.8,14.2 20.2,17 18.2,18.2" stroke="#9eb6de" strokeWidth="0.9" strokeLinecap="round"/>
          <circle cx="10.4" cy="11.0" r="2.3" fill="#06080e" stroke="#e2ecfc" strokeWidth="0.75"/>
          <circle cx="15.6" cy="11.0" r="2.3" fill="#06080e" stroke="#e2ecfc" strokeWidth="0.75"/>
          <g className="pet-eye">
            <circle cx="10.4" cy="11.0" r="1.0" fill="#f2f7ff"/><circle cx="15.6" cy="11.0" r="1.0" fill="#f2f7ff"/>
          </g>
          <path d="M12.1,12.4 L13,14.2 L13.9,12.4 Z" fill="#c4d6f2"/>
          <path d="M10.2,19.8 L10.2,21.8 M15.8,19.8 L15.8,21.8" stroke="#9ab0d4" strokeWidth="1.3" strokeLinecap="round"/>
        </svg>
      );
    case "gilded":
    case "helios":
      return (
        <svg viewBox="0 0 28 22" width="24" height="19" fill="none">
          <defs>
            <radialGradient id="petBeeBody" cx="35%" cy="28%" r="70%">
              <stop offset="0%" stopColor="#ffe999"/>
              <stop offset="55%" stopColor="#e6a422"/>
              <stop offset="100%" stopColor="#7a4c06"/>
            </radialGradient>
          </defs>
          <g className="pet-wing-l">
            <ellipse cx="9.8" cy="8.8" rx="4.6" ry="2.6" transform="rotate(-24 9.8 8.8)" fill="rgba(255,248,214,0.82)" stroke="#c98512" strokeWidth="0.8"/>
          </g>
          <g className="pet-wing-r">
            <ellipse cx="18.2" cy="8.8" rx="4.6" ry="2.6" transform="rotate(24 18.2 8.8)" fill="rgba(255,248,214,0.82)" stroke="#c98512" strokeWidth="0.8"/>
          </g>
          <ellipse cx="14" cy="13.5" rx="4.6" ry="5.4" fill="url(#petBeeBody)" stroke="#6e4405" strokeWidth="0.95"/>
          <path d="M10.0,12.4 H18.0 M10.0,15.2 H18.0" stroke="#6e4405" strokeWidth="1.15"/>
          <circle cx="14" cy="8.0" r="2.2" fill="#7d4f06"/>
          <circle cx="13.2" cy="7.5" r="0.55" fill="#fff9e2"/><circle cx="14.8" cy="7.5" r="0.55" fill="#fff9e2"/>
        </svg>
      );
    case "minecraft":
      return (
        <svg viewBox="0 0 28 24" width="26" height="22" fill="none">
          {/* Pixel Minecraft Bee */}
          <g className="pet-wing-l">
            <rect x="6" y="4" width="6" height="4" fill="rgba(235,248,255,0.88)" stroke="#7b9bb8" strokeWidth="0.7"/>
          </g>
          <g className="pet-wing-r">
            <rect x="16" y="4" width="6" height="4" fill="rgba(235,248,255,0.88)" stroke="#7b9bb8" strokeWidth="0.7"/>
          </g>
          <rect x="6" y="8" width="16" height="11" rx="1" fill="#f7c831" stroke="#422a08" strokeWidth="0.9"/>
          <rect x="10" y="8" width="3" height="11" fill="#4f330d"/>
          <rect x="15" y="8" width="3" height="11" fill="#4f330d"/>
          {/* Cute blocky blue eyes + antennae */}
          <rect x="18" y="11" width="3" height="3" fill="#4fd6ff"/>
          <rect x="19" y="11.5" width="1.5" height="1.5" fill="#0d2336"/>
          <path d="M19,8 V5 M21,8 V5" stroke="#422a08" strokeWidth="1.1"/>
        </svg>
      );
    case "rdr":
      return (
        <svg viewBox="0 0 32 26" width="28" height="23" fill="none">
          <defs>
            <radialGradient id="petMustang" cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#d98952"/>
              <stop offset="60%" stopColor="#944b21"/>
              <stop offset="100%" stopColor="#4d2109"/>
            </radialGradient>
          </defs>
          {/* Little RDR Mustang / Pony with cream mane & cowboy hat */}
          <path className="pet-tail" d="M7,16 C4,16 3,19 4.5,21" stroke="#f0dfc2" strokeWidth="2.4" strokeLinecap="round"/>
          <path className="pet-legs" d="M10,20 L9.5,24 M13,20 L13.5,24 M19,20 L18.5,24 M22,20 L22.5,24" stroke="#59280d" strokeWidth="1.8" strokeLinecap="round"/>
          <ellipse cx="15.5" cy="17" rx="7.2" ry="4.4" fill="url(#petMustang)" stroke="#3b1805" strokeWidth="0.85"/>
          <path d="M19,15 L21.5,9.5 L26,11.5 L25,14.5 L21.5,14.5 Z" fill="url(#petMustang)" stroke="#3b1805" strokeWidth="0.85" strokeLinejoin="round"/>
          {/* Cowboy hat */}
          <path d="M18.2,9.2 Q22,10.2 26.2,9.0" stroke="#361c0b" strokeWidth="1.6" strokeLinecap="round"/>
          <path d="M19.8,9.0 L20.6,5.8 Q22.2,6.4 23.8,5.8 L24.4,9.0 Z" fill="#5c3114" stroke="#2e1607" strokeWidth="0.7"/>
          <g className="pet-eye">
            <circle cx="22.8" cy="11.2" r="0.9" fill="#170a03"/>
            <circle cx="22.5" cy="10.9" r="0.3" fill="#fff"/>
          </g>
        </svg>
      );
    default:
      return null;
  }
}
