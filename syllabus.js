export const TRACKS = [
  { id: "board", label: "Boards · Class 12" },
  { id: "mains", label: "JEE Main" },
  { id: "advanced", label: "JEE Advanced" },
];

export const SUBJECTS = {
  board: ["Physics", "Chemistry", "Mathematics", "Computer Science"],
  mains: ["Physics", "Chemistry", "Mathematics"],
  advanced: ["Physics", "Chemistry", "Mathematics"],
};

const chapter = (id, name, grade = 12, extra = {}) => ({ id, name, grade, ...extra });

const boardCategories = {
  Physics: ["Concepts", "Explanation", "Derivations", "Easy problems", "Difficult problems"],
  Chemistry: ["Concepts", "Reactions", "Problems"],
  Mathematics: ["Concepts", "Problems", "Classic PYQs", "PYQs"],
  "Computer Science": ["Concepts", "Coding practice", "Practical work", "PYQs"],
};

const jeeCategories = ["Concepts", "Easy problems", "Moderate problems", "Difficult problems", "PYQs"];

const board = {
  Physics: [
    "Electric Charges and Fields",
    "Electrostatic Potential and Capacitance",
    "Current Electricity",
    "Moving Charges and Magnetism",
    "Magnetism and Matter",
    "Electromagnetic Induction",
    "Alternating Current",
    "Electromagnetic Waves",
    "Ray Optics and Optical Instruments",
    "Wave Optics",
    "Dual Nature of Radiation and Matter",
    "Atoms",
    "Nuclei",
    "Semiconductor Electronics",
  ].map((name, index) => chapter(`board-physics-${index + 1}`, name)),
  Chemistry: [
    chapter("board-chemistry-1", "Solutions", 12, { categories: ["Concepts", "Problems"] }),
    chapter("board-chemistry-2", "Electrochemistry", 12, { categories: ["Concepts", "Problems"] }),
    chapter("board-chemistry-3", "Chemical Kinetics", 12, { categories: ["Concepts", "Problems"] }),
    chapter("board-chemistry-4", "The d- and f-Block Elements", 12, { categories: ["Concepts", "Reactions", "Problems"] }),
    chapter("board-chemistry-5", "Coordination Compounds", 12, { categories: ["Concepts", "Reactions"] }),
    chapter("board-chemistry-6", "Haloalkanes and Haloarenes", 12, { categories: ["Concepts", "Reactions"] }),
    chapter("board-chemistry-7", "Alcohols, Phenols and Ethers", 12, { categories: ["Concepts", "Reactions"] }),
    chapter("board-chemistry-8", "Aldehydes, Ketones and Carboxylic Acids", 12, { categories: ["Concepts", "Reactions", "Problems"] }),
    chapter("board-chemistry-9", "Amines", 12, { categories: ["Concepts", "Reactions"] }),
    chapter("board-chemistry-10", "Biomolecules", 12, { categories: ["Concepts", "Reactions"] }),
  ],
  Mathematics: [
    "Relations and Functions",
    "Inverse Trigonometric Functions",
    "Matrices",
    "Determinants",
    "Continuity and Differentiability",
    "Applications of Derivatives",
    "Integrals",
    "Applications of Integrals",
    "Differential Equations",
    "Vector Algebra",
    "Three-Dimensional Geometry",
    "Linear Programming",
    "Probability",
  ].map((name, index) => chapter(`board-mathematics-${index + 1}`, name)),
  "Computer Science": [
    chapter("board-cs-1", "Computational Thinking and Programming — II", 12, {
      categories: ["Concepts", "Coding practice", "Practical work", "PYQs"],
    }),
    chapter("board-cs-2", "Computer Networks", 12, {
      categories: ["Concepts", "Questions", "PYQs"],
    }),
    chapter("board-cs-3", "Database Management (SQL and Python Connectivity)", 12, {
      categories: ["Concepts", "SQL practice", "Python–SQL practical", "PYQs"],
    }),
  ],
};

const jeePhysics = [
  ["Units and Measurements", 11],
  ["Kinematics", 11],
  ["Laws of Motion", 11],
  ["Work, Energy and Power", 11],
  ["Rotational Motion", 11],
  ["Gravitation", 11],
  ["Properties of Solids and Liquids", 11],
  ["Thermodynamics", 11],
  ["Kinetic Theory of Gases", 11],
  ["Oscillations and Waves", 11],
  ["Electrostatics", 12],
  ["Current Electricity", 12],
  ["Magnetic Effects of Current and Magnetism", 12],
  ["Electromagnetic Induction and Alternating Currents", 12],
  ["Electromagnetic Waves", 12],
  ["Optics", 12],
  ["Dual Nature of Matter and Radiation", 12],
  ["Atoms and Nuclei", 12],
  ["Experimental Skills", 12],
];

const jeeChemistry = [
  ["Some Basic Concepts in Chemistry", 11],
  ["Atomic Structure", 11],
  ["Chemical Bonding and Molecular Structure", 11],
  ["Chemical Thermodynamics", 11],
  ["Solutions", 12],
  ["Equilibrium", 11],
  ["Redox Reactions and Electrochemistry", 11],
  ["Chemical Kinetics", 12],
  ["Classification of Elements and Periodicity", 11],
  ["p-Block Elements", 12],
  ["d- and f-Block Elements", 12],
  ["Coordination Compounds", 12],
  ["Some Basic Principles of Organic Chemistry", 11],
  ["Hydrocarbons", 11],
  ["Organic Compounds Containing Halogens", 12],
  ["Organic Compounds Containing Oxygen", 12],
  ["Organic Compounds Containing Nitrogen", 12],
  ["Biomolecules", 12],
];

const jeeMathematics = [
  ["Sets, Relations and Functions", 11],
  ["Complex Numbers and Quadratic Equations", 11],
  ["Matrices and Determinants", 12],
  ["Permutations and Combinations", 11],
  ["Binomial Theorem", 11],
  ["Sequences and Series", 11],
  ["Limit, Continuity and Differentiability", 12],
  ["Integral Calculus", 12],
  ["Differential Equations", 12],
  ["Coordinate Geometry: Straight Lines and Circles", 11],
  ["Conic Sections", 11],
  ["Three-Dimensional Geometry", 12],
  ["Vector Algebra", 12],
  ["Statistics and Probability", 12],
  ["Trigonometry", 11],
];

const mainsOnly = {
  Physics: [["Electronic Devices", 12]],
  Chemistry: [
    ["Purification and Characterisation of Organic Compounds", 11],
    ["Principles Related to Practical Chemistry", 12],
  ],
  Mathematics: [],
};

const advancedOnly = {
  Physics: [],
  Chemistry: [
    ["States of Matter: Gases and Liquids", 11],
    ["Solid State", 12],
    ["Surface Chemistry", 12],
    ["Hydrogen", 11],
    ["s-Block Elements", 11],
    ["Isolation of Metals", 12],
    ["Principles of Qualitative Analysis", 12],
    ["Environmental Chemistry", 11],
    ["Polymers", 12],
    ["Chemistry in Everyday Life", 12],
    ["Practical Organic Chemistry", 12],
  ],
  Mathematics: [],
};

function makeJeeSubject(subject, topics, track) {
  const shared = topics.map(([name, grade], index) => chapter(
    `jee-${subject.toLowerCase()}-${index + 1}`,
    name,
    grade,
    { categories: jeeCategories, jeeMain: true, jeeAdvanced: true },
  ));
  const examOnlyTopics = (track === "mains" ? mainsOnly[subject] : advancedOnly[subject])
    .map(([name, grade], index) => {
      const availableInMain = track === "mains";
      return chapter(
        `jee-${subject.toLowerCase()}-${track}-only-${index + 1}`,
        name,
        grade,
        {
          categories: jeeCategories,
          jeeMain: availableInMain,
          jeeAdvanced: !availableInMain,
        },
      );
    });
  return [...shared, ...examOnlyTopics];
}

export const SYLLABUS = {
  board: Object.fromEntries(
    Object.entries(board).map(([subject, chapters]) => [
      subject,
      chapters.map((item) => ({
        ...item,
        categories: item.categories || boardCategories[subject],
        jeeMain: false,
        jeeAdvanced: false,
      })),
    ]),
  ),
  mains: Object.fromEntries([
    ["Physics", jeePhysics],
    ["Chemistry", jeeChemistry],
    ["Mathematics", jeeMathematics],
  ].map(([subject, topics]) => [subject, makeJeeSubject(subject, topics, "mains")])),
  advanced: Object.fromEntries([
    ["Physics", jeePhysics],
    ["Chemistry", jeeChemistry],
    ["Mathematics", jeeMathematics],
  ].map(([subject, topics]) => [subject, makeJeeSubject(subject, topics, "advanced")])),
};

export function chaptersFor(track, subject) {
  if (track === "board") return SYLLABUS.board[subject] || [];
  return SYLLABUS[track][subject] || [];
}
