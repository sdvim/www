export type Link = { text: string; href?: string; panel?: "team" | "timeline" };
export type Rich = (string | Link)[];
export type Message = { from: "visitor" | "steve"; text: string };
export type Row = { text: string; about: string; tone?: "dim" | "bold" };

export const plainText = (rich: Rich) =>
  rich.map((part) => (typeof part === "string" ? part : part.text)).join("");

export const overviewLabels = [
  "Timeline",
  "Status",
  "Output",
  "Users",
  "Focus",
  "Platform",
  "Title",
  "Role",
] as const;

export type Project = {
  slug: string;
  icon: string;
  company: string;
  project: string;
  alt: string;
  blurbs: [Rich, Rich];
  press: Link[];
  overview: Record<(typeof overviewLabels)[number], string>;
  thread: Message[];
  team?: Row[];
  timeline?: Row[];
};

export const homeBlurb: Rich = [
  "Design engineer living near Salt Lake City, ",
  { text: "Utah" },
  ". ",
  { text: "Now" },
  " interested in ",
  { text: "parenting" },
  ", ",
  { text: "outdoor computing" },
  ", ",
  { text: "collecting" },
  ", note-taking, ",
  { text: "tea" },
  ", and ",
  { text: "compact discs" },
  ".",
];

export const socials = [
  {
    text: "x.com/steve_dv",
    href: "https://x.com/steve_dv",
    about: "Musings on AI and tech",
  },
  {
    text: "are.na/steve",
    href: "https://are.na/steve",
    about: "Curations of inspiring visuals",
  },
];

export const projects: Project[] = [
  {
    slug: "courtyard-app",
    icon: "pack",
    company: "Courtyard",
    project: "Mobile App",
    alt: "Ripped Courtyard card pack beside a PSA 10 graded slab, front view",
    blurbs: [
      [
        "Built with Courtyard’s ",
        { text: "product team" },
        " to reimagine pack ripping, vault browsing, and instant buybacks as a tactile mobile experience.",
      ],
      [
        "Transformed a web-first marketplace into a 3D unboxing flow tuned for daily collectors across ",
        { text: "2025–2026" },
        ".",
      ],
    ],
    press: [{ text: "TechCrunch" }, { text: "Fortune" }],
    overview: {
      Timeline: "2025 – Present",
      Status: "Live",
      Output: "Mobile app",
      Users: "100k+",
      Focus: "3D & Motion",
      Platform: "Mobile",
      Title: "Design Engineer",
      Role: "Strategic direction",
    },
    thread: [],
  },
  {
    slug: "courtyard-slab",
    icon: "slab",
    company: "Courtyard",
    project: "Graded Slab",
    alt: "PSA 10 graded card slab, front view",
    blurbs: [
      [
        "Crafted with Courtyard’s ",
        { text: "design team" },
        " to bring physical PSA-graded cards into interactive 3D with foil shimmer and edge refraction.",
      ],
      [
        "Replaced static scans across the vault and marketplace in ",
        { text: "2025" },
        " so collectors can inspect card condition and luster on any screen.",
      ],
    ],
    press: [],
    overview: {
      Timeline: "2025",
      Status: "Live",
      Output: "3D viewer",
      Users: "100k+",
      Focus: "Shaders & Craft",
      Platform: "Mobile, Web",
      Title: "Design Engineer",
      Role: "Collaborative craft",
    },
    thread: [],
  },
  {
    slug: "national-2026",
    icon: "activation-display",
    company: "Courtyard",
    project: "Activation Display",
    alt: "Courtyard 48-tile LED activation display, front view",
    blurbs: [
      [
        "Created with Courtyard’s ",
        { text: "brand team" },
        " for the 2026 National Sports Collectors Convention—a 48-tile LED wall anchoring our booth.",
      ],
      [
        "Built real-time visualizers and spatial previews ahead of ",
        { text: "July 2026" },
        " so live booth rips triggered full-scale animations across the court.",
      ],
    ],
    press: [],
    overview: {
      Timeline: "2026",
      Status: "Event",
      Output: "LED installation",
      Users: "10k+",
      Focus: "Spatial Graphics",
      Platform: "Web",
      Title: "Design Engineer",
      Role: "End-to-end owner",
    },
    thread: [],
  },
  {
    slug: "light-stage",
    icon: "light-stage",
    company: "Google",
    project: "Light Stage",
    alt: "Relightables Light Stage sphere beside a studio monitor showing the capture UI, front view",
    blurbs: [
      [
        "Built alongside Google’s ",
        { text: "capture team" },
        "—a browser UI monitoring dual live camera feeds inside the Relightables volumetric sphere.",
      ],
      [
        "Ran on studio monitors across ",
        { text: "2020–2021" },
        " to align subjects, verify calibration, and preview relit volumetric captures in real time.",
      ],
    ],
    press: [{ text: "SIGGRAPH" }, { text: "VentureBeat" }],
    overview: {
      Timeline: "2020 – 2021",
      Status: "Internal",
      Output: "Control app",
      Users: "30",
      Focus: "Live Capture UI",
      Platform: "Web",
      Title: "UX Engineer",
      Role: "Collaborative build",
    },
    thread: [],
  },
  {
    slug: "nest-hub-aqi",
    icon: "nest-hub",
    company: "Google",
    project: "Nest Hub AQI",
    alt: "Google Nest Hub showing a local air quality reading, front view",
    blurbs: [
      [
        "Implemented with the ",
        { text: "Assistant team" },
        " to surface live local Air Quality Index readouts on Nest Hub’s ambient photo frame.",
      ],
      [
        "Shipped to smart displays worldwide in ",
        { text: "2021" },
        " during wildfire season, adding glanceable status tiers and voice forecast cards.",
      ],
    ],
    press: [{ text: "9to5Google" }, { text: "Android Police" }],
    overview: {
      Timeline: "2021",
      Status: "Shipped",
      Output: "Ambient widget",
      Users: "10M+",
      Focus: "Glanceable UI",
      Platform: "Flutter",
      Title: "UX Engineer",
      Role: "Scoped execution",
    },
    thread: [],
  },
  {
    slug: "gem",
    icon: "gem",
    company: "Essential",
    project: "GEM Prototype",
    alt: "Essential GEM prototype, front view",
    blurbs: [
      [
        "Built with Essential’s ",
        { text: "design team", panel: "team" },
        " as a web prototype to research and validate interactions and apps on GEM’s narrow form factor.",
      ],
      [
        "Essential shut down in ",
        { text: "February 2020", panel: "timeline" },
        " before GEM could ship—slow PH-1 sales, leadership controversy, and tightening funding left no runway for production.",
      ],
    ],
    press: [{ text: "The Verge" }, { text: "Wired" }, { text: "TechCrunch" }],
    overview: {
      Timeline: "Oct 2018 – Feb 2020",
      Status: "Cancelled",
      Output: "Prototype",
      Users: "100",
      Focus: "OS & Gestures",
      Platform: "Web",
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
      { text: "Max Keene", about: "Interaction Designer" },
      { text: "Daniel Stanley", about: "Visual Designer" },
      { text: "Deepak Varadharaj", about: "Visual Designer" },
      { text: "Scott Ysebert", about: "Lead UX Engineer" },
      { text: "Wei Si", about: "UX Engineer" },
      { text: "Steve Della Valentina", about: "UX Engineer", tone: "bold" },
    ],
    timeline: [
      { text: "Project kickoff", about: "Aug 2018", tone: "dim" },
      { text: "Joined the team", about: "Oct 2018", tone: "bold" },
      { text: "First hardware prototype", about: "Jan 2019" },
      { text: "Ideation", about: "—" },
      { text: "Pre-production hardware", about: "Jan 2020" },
      { text: "Essential shuts down", about: "Feb 2020", tone: "bold" },
    ],
  },
];
