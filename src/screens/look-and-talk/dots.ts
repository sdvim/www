const DOT_HEIGHT = 9.5;
const MURMUR = 0.2;
const SPEECH_MS = 3_400;
const BEAT_MS = 1_933;
const LEAD_IN_MS = 111;
const KICK_AFTER_MS = 822;
const KICK_MS = 833;
const KICK_STAGGER_MS = 67;

const speech = [
  [
    41, 34, 35, 45, 51, 49, 42, 37, 41, 40, 30, 42, 47, 42, 31, 34, 32, 32, 36,
    35, 35, 44, 42, 30, 42, 42, 33, 35, 38, 35, 32, 34, 38, 40, 38, 39, 40, 37,
    31, 34, 38, 43, 46, 40, 31, 36, 41, 45, 45, 41, 32,
  ],
  [
    20.5, 22, 26, 30, 29, 26, 25, 23, 20, 24, 28, 29, 25, 21, 23, 25, 21, 23,
    20, 23, 25, 20, 24, 21, 23, 25, 24, 23, 24, 27, 27, 25, 23, 24, 25, 22, 21,
    22, 21, 23, 26, 26, 20, 26, 28, 25, 21, 20, 21, 22, 21,
  ],
  [
    37, 46, 47, 41, 37, 36.5, 35, 30, 38, 48, 49, 42, 30, 37, 31, 40, 36, 36,
    42, 33, 35, 31, 39, 41, 36, 32, 33, 38, 37, 32, 31, 32, 34, 31, 39, 39, 36,
    36, 43, 44, 32, 43, 45, 34, 41, 47, 47, 44, 39, 34, 30,
  ],
  [
    26, 22, 20, 19, 22, 24, 21, 24, 27, 26, 24, 23, 25, 28, 25, 20, 24, 24, 23,
    22, 22, 21, 20, 21, 22, 23, 26, 27, 27, 24, 22, 24, 27, 29, 28, 28, 29, 27,
    20, 28, 28, 22, 26, 30, 30, 28, 25, 21, 22, 22, 21,
  ],
];

export const dots = "<i><b></b></i>".repeat(speech.length);

const animateBars = (holder: Element, loudness: number) =>
  [...holder.querySelectorAll("b")].map((dot, i) =>
    dot.animate(
      {
        height: speech[i]!.map(
          (height) => `${1 + (height / DOT_HEIGHT - 1) * loudness}em`,
        ),
      },
      { duration: SPEECH_MS, iterations: Infinity },
    ),
  );

export const animateSpeech = (holder: Element) => animateBars(holder, 1);

export const animateMurmur = (holder: Element) => animateBars(holder, MURMUR);

const kick = (dot: number, beats: number): Keyframe[] =>
  Array.from({ length: beats }, (_, beat) => {
    const place = (dot - beat + beats) % beats;
    const start = beat * BEAT_MS + KICK_AFTER_MS + place * KICK_STAGGER_MS;
    const duration = beats * BEAT_MS;
    return [
      {
        offset: start / duration,
        transform: `rotate(${beat * 180}deg)`,
        easing: "cubic-bezier(0.2, 0.4, 0.3, 1)",
      },
      {
        offset: (start + KICK_MS) / duration,
        transform: `rotate(${(beat + 1) * 180}deg)`,
      },
    ];
  }).flat();

export const animateThinking = (holder: Element) =>
  [...holder.querySelectorAll("i")].flatMap((dot, i, { length }) => [
    dot.animate(
      { rotate: ["0turn", "1turn"] },
      { duration: BEAT_MS, iterations: Infinity },
    ),
    dot.animate(
      [
        { transform: "none" },
        ...kick(i, length),
        { transform: `rotate(${length * 180}deg)` },
      ],
      {
        delay: LEAD_IN_MS,
        duration: length * BEAT_MS,
        iterations: Infinity,
      },
    ),
  ]);
