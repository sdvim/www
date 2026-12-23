export type Rich = (
  string | { text: string; panel: "team" | "timeline" | "sources" }
)[];
export type Message = { from: "visitor" | "steve"; text: string };
export type Row = { text: string; about: string; dim?: true };
export type Source = { about: string; names: { text: string; href: string }[] };

export const plainText = (rich: Rich) =>
  rich.map((part) => (typeof part === "string" ? part : part.text)).join("");

export const overviewLabels = [
  "Timeline",
  "Status",
  "Output",
  "Users",
  "Title",
  "Role",
] as const;

export type Project = {
  path: string;
  slug: string;
  icon: string;
  company: string;
  project: string;
  alt: string;
  blurb: Rich;
  press: string[];
  overview: Record<(typeof overviewLabels)[number], string>;
  thread: Message[];
  isDarkRoom?: boolean;
  team?: Row[];
  timeline?: Row[];
  sources?: Source[];
  dockOnly?: true;
};

export const homeBlurb =
  "Design engineer living near Salt Lake City, Utah. Now interested in parenting, outdoor computing, collecting, note-taking, tea, and compact discs.";

export const socials = [
  { site: "X", handle: "@steve_dv", href: "https://x.com/steve_dv" },
  { site: "Are.na", handle: "@steve", href: "https://are.na/steve" },
];

export const projects: Project[] = [
  {
    path: "/courtyard/mobile-app",
    slug: "courtyard-app",
    icon: "pack",
    company: "Courtyard",
    project: "Mobile App",
    alt: "Ripped Courtyard card pack beside a PSA 9 graded slab, front view",
    blurb: [
      "Built with Courtyard’s product team to make pack ripping, vault browsing, and instant buybacks feel tactile on mobile. The web-first marketplace became a 3D unboxing flow for daily collectors.",
    ],
    press: [],
    overview: {
      Timeline: "2025 – Present",
      Status: "Live",
      Output: "Mobile app",
      Users: "100,000+",
      Title: "Design Engineer",
      Role: "Strategic direction",
    },
    thread: [],
  },
  {
    path: "/courtyard/slab",
    slug: "courtyard-slab",
    icon: "slab",
    company: "Courtyard",
    project: "Graded Slab",
    alt: "PSA 9 graded card slab, front view",
    blurb: [
      "Crafted with Courtyard’s design team to bring graded cards into interactive 3D, with foil shimmer and edge refraction. It replaced static scans, so collectors can inspect condition on any screen.",
    ],
    press: [],
    overview: {
      Timeline: "2025",
      Status: "Live",
      Output: "3D viewer",
      Users: "100,000+",
      Title: "Design Engineer",
      Role: "Collaborative craft",
    },
    thread: [],
  },
  {
    path: "/courtyard/national-2026",
    slug: "national-2026",
    icon: "activation-display",
    company: "Courtyard",
    project: "Activation Display",
    alt: "Courtyard 48-tile LED activation display, front view",
    blurb: [
      "Created with Courtyard’s brand team for the 2026 National Sports Collectors Convention. Live rips at the booth triggered full-scale animations across a 48-tile LED wall.",
    ],
    press: [],
    overview: {
      Timeline: "2026",
      Status: "Event",
      Output: "LED installation",
      Users: "10,000+",
      Title: "Design Engineer",
      Role: "End-to-end owner",
    },
    thread: [],
  },
  {
    path: "/google/light-stage",
    slug: "light-stage",
    icon: "light-stage",
    company: "Google",
    project: "Light Stage",
    alt: "Relightables Light Stage sphere beside a studio monitor showing the capture UI, front view",
    blurb: [
      "Built alongside Google’s capture team to monitor two live camera feeds inside the Relightables sphere. It ran on studio monitors to align subjects, verify calibration, and preview relit captures.",
    ],
    press: [],
    overview: {
      Timeline: "2020 – 2021",
      Status: "Internal",
      Output: "Control app",
      Users: "30",
      Title: "UX Engineer",
      Role: "Collaborative build",
    },
    thread: [],
    isDarkRoom: true,
  },
  {
    path: "/google/nest-hub-aqi",
    slug: "nest-hub-aqi",
    icon: "nest-hub",
    company: "Google",
    project: "Nest Hub AQI",
    alt: "Google Nest Hub showing a local air quality reading, front view",
    blurb: [
      "Built with the Assistant team to show ",
      { text: "live local air quality", panel: "sources" },
      " on Nest Hub’s ambient photo frame. It launched in the US during the 2021 wildfire season, with status tiers and voice forecast cards.",
    ],
    press: [
      "nest-hub-aqi-9to5google",
      "nest-hub-aqi-android-police",
      "nest-hub-aqi-gizmodo",
    ],
    overview: {
      Timeline: "2021",
      Status: "Shipped",
      Output: "Ambient widget",
      Users: "10,000,000+",
      Title: "UX Engineer",
      Role: "Scoped execution",
    },
    thread: [],
    sources: [
      {
        about: "Air quality on Nest Hub",
        names: [
          { text: "AirNow", href: "https://www.airnow.gov/" },
          { text: "PurpleAir", href: "https://www2.purpleair.com/" },
        ],
      },
      {
        about: "Air quality here",
        names: [
          { text: "AirNow", href: "https://www.airnow.gov/" },
          { text: "CAMS", href: "https://atmosphere.copernicus.eu/" },
        ],
      },
      {
        about: "Weather here",
        names: [{ text: "Open-Meteo", href: "https://open-meteo.com/" }],
      },
      {
        about: "Map here",
        names: [
          {
            text: "OpenStreetMap",
            href: "https://www.openstreetmap.org/copyright",
          },
        ],
      },
    ],
  },
  {
    path: "/google/look-and-talk",
    slug: "look-and-talk",
    icon: "nest-hub-max",
    company: "Google",
    project: "Look and Talk",
    alt: "Google Nest Hub Max with the four Assistant dots in the corner of its photo frame, front view",
    blurb: [
      "Built with Google’s ",
      { text: "Assistant team", panel: "team" },
      " so people can talk to Nest Hub Max by looking at it, without saying “Hey Google.” Eight on-device models read gaze, distance, voice, and intent.",
    ],
    press: ["look-and-talk-google-research", "look-and-talk-9to5google"],
    overview: {
      Timeline: "2021",
      Status: "Shipped",
      Output: "Assistant feature",
      Users: "1,000,000+",
      Title: "UX Engineer",
      Role: "Engineering",
    },
    thread: [],
    team: [
      { text: "Tuan Anh Nguyen", about: "Research, Engineering, Lead" },
      { text: "Hideaki Matsui", about: "Design" },
      { text: "Steve Della Valentina", about: "Engineering" },
    ],
    dockOnly: true,
  },
  {
    path: "/essential/gem",
    slug: "gem",
    icon: "gem",
    company: "Essential",
    project: "GEM Prototype",
    alt: "Essential GEM prototype, front view",
    blurb: [
      "Built with Essential’s ",
      { text: "design team", panel: "team" },
      " as a web prototype to test interactions and apps on GEM’s narrow form factor. Essential shut down in ",
      { text: "February 2020", panel: "timeline" },
      ", before GEM could ship.",
    ],
    press: ["gem-the-verge", "gem-wired", "gem-techcrunch"],
    overview: {
      Timeline: "Oct 2018 – Feb 2020",
      Status: "Cancelled",
      Output: "Prototype",
      Users: "100",
      Title: "UX Engineer",
      Role: "Directed exploration",
    },
    thread: [
      { from: "visitor", text: "What was this for?" },
      { from: "steve", text: "We honestly never knew." },
      {
        from: "steve",
        text: "It was fun to make but it really had no direction.",
      },
    ],
    team: [
      { text: "Kumi Akiyoshi", about: "Design Director" },
      { text: "Hugh Hitchens", about: "Producer" },
      {
        text: "Daniel Stanley, Max Keene, Deepak Varadharaj",
        about: "Design",
      },
      {
        text: "Scott Ysebert, Steve Della Valentina, Wei Si",
        about: "Engineering",
      },
    ],
    timeline: [
      { text: "Project kickoff", about: "Aug 2018", dim: true },
      { text: "Joined the team", about: "Oct 2018" },
      { text: "First hardware prototype", about: "Jan 2019" },
      { text: "Ideation", about: "—" },
      { text: "Pre-production hardware", about: "Jan 2020" },
      { text: "Essential shuts down", about: "Feb 2020" },
    ],
  },
];

export const homeProjects = projects.filter((p) => !p.dockOnly);
