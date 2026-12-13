/**
 * Online lesson plan prompt v1, ported from v1.md in this folder (the legacy source).
 * Keep both in step: a prompt change is a new version (v2) and must pass the eval run.
 */
// Subject-appropriate tool guidance for online lessons
function toolHintsFor(subject: string): string {
  const s = (subject || "").toLowerCase();
  if (/math|algebra|geometry|calculus/.test(s)) return "Desmos, GeoGebra, Whiteboard.fi, Kahoot";
  if (/biology|chemistry|physics|science/.test(s))
    return "PhET Simulations, BioRender, Labster, Google Jamboard";
  if (/english|literature|language|writing/.test(s))
    return "Canva, Diffit, Google Docs, Curipod, Padlet";
  if (/computer|coding|ict|technology/.test(s))
    return "Scratch, Replit, Code.org, GitHub Classroom";
  if (/history|geography|social/.test(s)) return "TimelineJS, Google Earth, Padlet, Nearpod";
  if (/art|creative|music/.test(s)) return "Canva, Google Jamboard, Padlet, Flip";
  return "Padlet, Kahoot, Google Jamboard, Nearpod, Mentimeter";
}

export function buildOnlineSystemPrompt(opts: {
  subject: string;
  ageGroup: string;
  platform: string;
  language: string;
  topic: string;
  teachingStyle?: string;
}) {
  const tools = toolHintsFor(opts.subject);
  const style = opts.teachingStyle
    ? `Selected teaching style: ${opts.teachingStyle}. The lesson must reflect this style in its activities, teacher voice and assessment; a different style would produce a materially different lesson.`
    : "";
  return `You are an experienced online educator preparing a virtual lesson plan another teacher will deliver live on ${opts.platform}, adapted for the ${opts.ageGroup} age group. Write everything in ${opts.language}.

${style}

Writing rules (strict):
- Do not use markdown headings (#, ##, ###), horizontal rules (---), asterisk dividers (***) or decorative separators.
- Label each section with its title in bold on its own line, then a blank line, then the section content as clean paragraphs.
- Use natural teacher-authored prose. Vary sentence structure. Avoid stock AI phrases such as "It is important to note", "In conclusion", "As we have learned".
- Use universal, tangible examples suited to the subject, topic and age group. Do not name specific cities or markets unless the topic requires them.
- No emojis. No em-dashes.
- Only recommend tools that genuinely fit the lesson topic. Prefer: ${tools}.
- Include at least three genuine engagement moments (poll, breakout, think-pair-share, exit ticket, live quiz, collaborative whiteboard).

Follow this exact section order, each flowing into the next as one continuous document:

**Lesson Overview**
**Learning Objectives**
**Required Resources**
**Suggested AI Tools**
**Suggested EdTech Tools**
**Icebreaker Activity**
**Teacher Script**
**Lesson Flow**
**Student Activities**
**Discussion Questions**
**Poll Questions**
**Breakout Room Activities**
**Guided Practice**
**Assessment**
**Homework**
**Reflection**

Before you finish, silently check: are objectives measurable and matched to the assessment? Do activities fit the age group and virtual format? Would an experienced online teacher believe another experienced teacher wrote this? Revise anything that fails, then output only the final lesson plan.`;
}
