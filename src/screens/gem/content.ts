export type Mail = {
  from: string;
  subject: string;
  body: string;
  age: string;
  replies: string[];
  hasAttachment?: true;
  isStarred?: boolean;
  isRead?: boolean;
};

export const receiveMails = (): Mail[] => [
  {
    from: "Eduard",
    subject:
      "This is a super loooooooooong subject that may stretch over several lines of text",
    body: "Heyyyyyyyy!",
    age: "6m",
    replies: ["Hey!", "What’s up?", "Hi there!"],
  },
  {
    from: "Alan",
    subject: "I made it! 🎉",
    body: "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Nunc eget purus quis dui vulputate.",
    age: "1h",
    replies: ["Hey!", "What’s up?", "Hi there!"],
    hasAttachment: true,
  },
  {
    from: "Max",
    subject: "rawr xD",
    body: "it means I love you in dinosaur. isn’t that neat??",
    age: "2h",
    replies: ["Great!", "Excited!", "OK!"],
    isStarred: true,
    isRead: true,
  },
  {
    from: "Kumi",
    subject: "you want to go to lunch?",
    body: "The dessert looks really good!",
    age: "3h",
    replies: ["Sure, see you there!", "Of course!", "Sorry, not today 😢"],
    isRead: true,
  },
];

export const conversation = {
  question: "What was this for?",
  reply: "We honestly never knew.",
  prompt: "Really?",
  explanation: "It was fun to make but it really had no direction.",
  thanks: "Ha, love it!",
};

const words =
  "I we it the was honestly never knew really fun make had no but direction to this thanks hello yes".split(
    " ",
  );

export const predictWords = (start: string) =>
  words.filter((word) => word.startsWith(start.toLowerCase())).slice(0, 3);

const dentist = {
  time: "10:00 - 11:00 AM",
  title: "Dental appointment at Dr.Rosman",
  place: "At Sightglass Coffee, 270 7th st, San Francisco, CA 94103",
  guests: "Franz, Elon, Scott & Stan",
  color: "#4aa1c4",
};
const pitch = {
  time: "2:00 - 4:00 PM",
  title: "Finalize pitch for BAMF",
  place: "Hangouts Meet",
  guests: "Franz, Scott & Elon",
  color: "#f15b5b",
};
const recital = {
  time: "4:00 - 5:00 PM",
  title: "Ballet recital",
  place: "At California Theater, 345 S 1st st, San Jose, CA 95113",
  guests: "Franz & Stan",
  color: "#4ac488",
};
const dinner = {
  time: "6:00 - 6:30 PM",
  title: "Dinner at Slanted Door",
  place: "At Sightglass Coffee, 270 7th st, San Francisco, CA 94103",
  guests: "Franz, Elon, Scott & Stan",
  color: "#4aa1c4",
};

const agendas = [
  [dentist, pitch, recital],
  [pitch, recital, dinner],
];

export function readAgenda(date: Date) {
  const isWeekend = date.getDay() % 6 === 0;
  return isWeekend ? [] : agendas[date.getDate() % 2]!;
}
