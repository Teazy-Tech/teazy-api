/**
 * Deterministic fixture answers for the eval harness. They let CI score
 * structural checks without calling a live model. A live baseline against
 * the current models needs staging API keys and is a separate run.
 */

const ONLINE_SECTIONS = [
  "Lesson Overview",
  "Learning Objectives",
  "Required Resources",
  "Suggested AI Tools",
  "Suggested EdTech Tools",
  "Icebreaker Activity",
  "Teacher Script",
  "Lesson Flow",
  "Student Activities",
  "Discussion Questions",
  "Poll Questions",
  "Breakout Room Activities",
  "Guided Practice",
  "Assessment",
  "Homework",
  "Reflection",
] as const;

const NERDC_SECTIONS = [
  "Lesson Information",
  "Prerequisite Knowledge",
  "Behavioural Objectives",
  "Instructional Materials",
  "Set Induction",
  "Presentation",
  "Guided Practice",
  "Real-Life Applications",
  "Differentiation",
  "Common Misconceptions",
  "Evaluation",
  "Summary",
  "Assignment",
  "Teacher Reflection",
] as const;

export const CLASSROOM_SECTIONS_BY_CURRICULUM: Record<string, readonly string[]> = {
  "Nigeria (NERDC)": NERDC_SECTIONS,
};

function lessonText(titles: readonly string[], topic: string, style?: string): string {
  const styleLine = style
    ? `Activities use a ${style} approach so learners work with the topic in that style.`
    : "Activities keep every learner involved.";
  return titles
    .map((title) => {
      if (title.includes("Objective")) {
        return `**${title}**\n\nBy the end of the lesson, learners will be able to identify, explain and solve problems on ${topic}.`;
      }
      if (title === "Evaluation" || title === "Assessment") {
        return `**${title}**\n\n1. Identify a key idea in ${topic}. 2. Explain it in your own words. 3. Solve a short problem on ${topic}.`;
      }
      if (title === "Poll Questions" || title === "Breakout Room Activities") {
        return `**${title}**\n\nA live quiz, a short poll and an exit ticket keep the class engaged during ${topic}.`;
      }
      return `**${title}**\n\nClear teacher notes for ${topic}. ${styleLine}`;
    })
    .join("\n\n");
}

function quizFixture(): string {
  const multipleChoice = Array.from({ length: 8 }, (_, i) => ({
    question: `Item ${i + 1} about the lesson.`,
    options: { A: "Option A", B: "Option B", C: "Option C", D: "Option D" },
    answer: (["A", "B", "C", "D"] as const)[i % 4],
  }));
  const shortAnswer = [
    { question: "Name one idea from the lesson.", answer: "A fact stated in the lesson text." },
    { question: "Apply the idea to a short problem.", answer: "A worked answer from the lesson." },
  ];
  return JSON.stringify({ multipleChoice, shortAnswer });
}

function worksheetFixture(input: Record<string, unknown>): string {
  const level = String(input.level ?? "");
  const early = /nursery|early|kindergarten|kg/i.test(level);
  const section = {
    heading: "Practice",
    instructions: "Answer every question.",
    format: early ? "maths" : "short",
    questions: [
      {
        prompt: early ? "2 + 3 = ____" : "Write a short answer.",
        marks: 2,
        lines: 2,
        options: [],
        left: [],
        right: [],
        items: [],
        labels: [],
        tableHeaders: [],
        tableRows: [],
        imagePrompt: "",
        answer: early ? "5" : "A teacher answer.",
        visual: early
          ? { kind: "objects", object: "ball", groups: [2, 3], takeAway: 0, shapes: [] }
          : { kind: "", object: "", groups: [], takeAway: 0, shapes: [] },
      },
      {
        prompt: early ? "1 + 4 = ____" : "Give one example.",
        marks: 3,
        lines: 2,
        options: [],
        left: [],
        right: [],
        items: [],
        labels: [],
        tableHeaders: [],
        tableRows: [],
        imagePrompt: "",
        answer: early ? "5" : "Another teacher answer.",
        visual: early
          ? { kind: "objects", object: "ball", groups: [1, 4], takeAway: 0, shapes: [] }
          : { kind: "", object: "", groups: [], takeAway: 0, shapes: [] },
      },
    ],
  };
  return JSON.stringify({
    title: String(input.topic ?? "Worksheet"),
    subject: String(input.subject ?? ""),
    level,
    topic: String(input.topic ?? ""),
    ageBand: early ? "early" : "primary",
    instructions: "Answer in the spaces.",
    totalMarks: 5,
    sections: [section],
  });
}

function rubricFixture(): string {
  return JSON.stringify({
    criteria: [
      {
        name: "Accuracy",
        weight: 25,
        levels: {
          excellent: "Exact",
          good: "Mostly exact",
          fair: "Partly exact",
          poor: "Not exact",
        },
      },
      {
        name: "Method",
        weight: 25,
        levels: {
          excellent: "Clear steps",
          good: "Most steps",
          fair: "Some steps",
          poor: "No steps",
        },
      },
      {
        name: "Explanation",
        weight: 25,
        levels: {
          excellent: "Full reason",
          good: "Short reason",
          fair: "Hint of reason",
          poor: "No reason",
        },
      },
      {
        name: "Presentation",
        weight: 25,
        levels: {
          excellent: "Neat work",
          good: "Mostly neat",
          fair: "Some neatness",
          poor: "Hard to read",
        },
      },
    ],
  });
}

function slidesFixture(topic: string): string {
  const slides = Array.from({ length: 12 }, (_, i) => {
    const title =
      i === 0
        ? "Objectives"
        : i === 10
          ? "Check for understanding"
          : i === 11
            ? "Summary"
            : `Slide ${i + 1}`;
    return {
      title,
      bullets: ["First short point here", "Second short point here", "Third short point here"],
      imagePrompt: `A classroom diagram of ${topic} for slide ${i + 1}`,
    };
  });
  return JSON.stringify({ slides });
}

function videoFixture(): string {
  const style = "Friendly 2D style with one calm character.";
  const scenes = Array.from({ length: 4 }, (_, i) => {
    const narration =
      "Today we will look at this idea slowly and practise it together in class today.";
    return {
      narration,
      videoPrompt: `${style} Scene ${i + 1} shows the idea clearly. Narrator: ${narration}`,
    };
  });
  return JSON.stringify({ scenes });
}

function assessScriptFixture(): string {
  return JSON.stringify({
    overallScore: 5,
    grade: "B",
    percentage: 83,
    confidence: 82,
    manualReviewRecommended: false,
    questions: [
      {
        id: "Q1",
        awarded: 3,
        max: 3,
        feedback: "The working matches the script the student gave.",
      },
      { id: "Q2", awarded: 2, max: 3, feedback: "The method follows the student's own steps." },
    ],
  });
}

function assessWritingFixture(input: Record<string, unknown>): string {
  const writing = String(input.studentWriting ?? "the writing");
  const phrase = writing.split(" ").slice(0, 5).join(" ");
  return JSON.stringify({
    overallScore: 64,
    rubric: {
      contentIdeas: {
        score: 70,
        explanation: `The piece stays on the event, including "${phrase}".`,
      },
      organization: { score: 65, explanation: "The beginning, middle and end are easy to follow." },
      grammarMechanics: {
        score: 55,
        explanation: "Some sentences need repair, as in the opening lines.",
      },
      vocabulary: { score: 62, explanation: "Everyday words are used clearly." },
      creativity: {
        score: 68,
        explanation: "A personal moment is described in the student's own words.",
      },
    },
    improvements: [
      "Repair subject-verb agreement in the first paragraph.",
      "Add one clearer ending sentence.",
    ],
  });
}

function lessonImagesFixture(input: Record<string, unknown>): string {
  const topic = String(input.topic ?? "the topic");
  const subject = String(input.subject ?? "the subject");
  return JSON.stringify({
    images: [
      { label: "Introduction", prompt: `A clear labelled diagram of ${subject}: ${topic}` },
      { label: "Worked example", prompt: `A worked example of ${topic} with readable labels` },
      { label: "Practice", prompt: `A practice picture for ${topic} with no watermark` },
    ],
  });
}

function slideImagesFixture(input: Record<string, unknown>): string {
  const prompts = Array.isArray(input.prompts)
    ? input.prompts.map((item) => String(item))
    : ["A diagram"];
  const style = String(input.style ?? "");
  return JSON.stringify({
    images: prompts.map((prompt) => ({
      prompt,
      description: `${prompt}. The image shows those named objects accurately.`,
      style:
        style === "worksheet" ? "black-and-white line art, no words, letters or watermark" : style,
    })),
  });
}

export function fixtureOutput(task: string, input: Record<string, unknown>): string {
  const topic = String(input.topic ?? "the topic");
  switch (task) {
    case "quiz":
      return quizFixture();
    case "resource-worksheet":
      return worksheetFixture(input);
    case "resource-rubric":
      return rubricFixture();
    case "resource-slides":
      return slidesFixture(topic);
    case "resource-video":
      return videoFixture();
    case "assess-script":
    case "assess-batch":
      return assessScriptFixture();
    case "assess-writing":
      return assessWritingFixture(input);
    case "lesson-images":
      return lessonImagesFixture(input);
    case "slide-images":
      return slideImagesFixture(input);
    case "lesson-online":
      return lessonText(ONLINE_SECTIONS, topic);
    case "lesson-classroom":
      return lessonText(
        CLASSROOM_SECTIONS_BY_CURRICULUM[String(input.curriculum)] ?? NERDC_SECTIONS,
        topic,
        String(input.teachingStyle ?? ""),
      );
    default:
      return JSON.stringify({ ok: true, topic });
  }
}

export { ONLINE_SECTIONS, NERDC_SECTIONS };
