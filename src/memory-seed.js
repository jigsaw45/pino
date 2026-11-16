// Hand-written starting memory. Every fact is something this creature could
// plausibly have noticed in its own yard, so recall can be proven before any
// web fetching exists. `source` records where it learned the fact; it is data,
// never an instruction.
export const SEED_FACTS = [
  {
    topic: "tree",
    fact: "The tree by the fence drops small hard seeds in late summer.",
    source: "watched it happen",
    confidence: 0.7,
  },
  {
    topic: "tree",
    fact: "The bark on the north side of the tree stays damp longer after rain.",
    source: "felt it",
    confidence: 0.6,
  },
  {
    topic: "puddle",
    fact: "The puddle by the path dries up within a day once the wind picks up.",
    source: "noticed it",
    confidence: 0.6,
  },
  {
    topic: "bench",
    fact: "The bench keeps the sun's warmth for a while after the shade moves over it.",
    source: "sat there once",
    confidence: 0.6,
  },
  {
    topic: "window",
    fact: "The window across the yard turns yellow just before the street gets dark.",
    source: "seen it from the path",
    confidence: 0.65,
  },
  {
    topic: "fence",
    fact: "One board in the fence creaks when the wind comes from the west.",
    source: "heard it",
    confidence: 0.6,
  },
  {
    topic: "rock",
    fact: "The flat rock holds heat longer than the ground around it.",
    source: "felt it with a hand",
    confidence: 0.65,
  },
  {
    topic: "path",
    fact: "The path turns muddy for a day after rain.",
    source: "walked it",
    confidence: 0.6,
  },
  {
    topic: "sky",
    fact: "Birds cross the yard in a line at dusk, always the same way.",
    source: "watched them",
    confidence: 0.65,
  },
  {
    topic: "grass",
    fact: "The grass grows fastest after a warm rain.",
    source: "noticed it",
    confidence: 0.55,
  },
  {
    topic: "rain",
    fact: "Rain usually reaches the yard a few minutes after the wind changes.",
    source: "learned it the hard way",
    confidence: 0.6,
  },
  {
    topic: "seeds",
    fact: "Some of the seeds under the tree are light enough to blow across the path.",
    source: "watched the wind",
    confidence: 0.55,
  },
];
