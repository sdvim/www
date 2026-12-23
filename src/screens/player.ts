import algorithm from "./covers/algorithm.webp?url&no-inline";
import anotherThing from "./covers/another-thing.webp?url&no-inline";
import essexHoney from "./covers/essex-honey.avif?url&no-inline";
import thankUNext from "./covers/thank-u-next.webp?url&no-inline";

const RESTART_AFTER_SECONDS = 3;

export const tracks = [
  {
    name: "Somewhere in Between",
    artist: "Blood Orange",
    cover: essexHoney,
    tint: "#7c4a40",
    seconds: 203,
  },
  {
    name: "thank u, next",
    artist: "Ariana Grande",
    cover: thankUNext,
    tint: "#97878c",
    seconds: 207,
  },
  {
    name: "Algorithm",
    artist: "Muse",
    cover: algorithm,
    tint: "#5b3b6b",
    seconds: 245,
  },
  {
    name: "Another Thing",
    artist: "HOMESHAKE",
    cover: anotherThing,
    tint: "#8a8a8a",
    seconds: 170,
  },
];

export const formatSeconds = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

class Player extends EventTarget {
  #state = {
    index: 0,
    seconds: 0,
    isPlaying: false,
    liked: [] as string[],
    ...JSON.parse(localStorage.player ?? "{}"),
  };

  constructor() {
    super();
    setInterval(() => {
      if (!this.isPlaying) return;
      if (this.seconds < this.track.seconds)
        this.#change({ seconds: this.seconds + 1 });
      else this.next();
    }, 1_000);
  }

  get track() {
    return tracks[this.#state.index]!;
  }
  get seconds(): number {
    return this.#state.seconds;
  }
  get isPlaying(): boolean {
    return this.#state.isPlaying;
  }
  get isLiked() {
    return this.#state.liked.includes(this.track.name);
  }

  toggle() {
    this.#change({ isPlaying: !this.isPlaying });
  }

  play(index: number) {
    this.#change({ index, seconds: 0, isPlaying: true });
  }

  next() {
    this.#skip(1);
  }

  previous() {
    this.#skip(this.seconds > RESTART_AFTER_SECONDS ? 0 : -1);
  }

  like() {
    const { name } = this.track;
    const others = this.#state.liked.filter((liked: string) => liked !== name);
    this.#change({ liked: this.isLiked ? others : [...others, name] });
  }

  #skip(by: number) {
    const index = (this.#state.index + by + tracks.length) % tracks.length;
    this.#change({ index, seconds: 0 });
  }

  #change(change: object) {
    localStorage.player = JSON.stringify(Object.assign(this.#state, change));
    this.dispatchEvent(new Event("change"));
  }
}

export const player = new Player();
