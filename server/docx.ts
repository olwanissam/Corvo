import { AlignmentType, BorderStyle, Document, LevelFormat, Packer, Paragraph, Tab, TabStopType, TextRun } from 'docx';

/**
 * Turns a résumé written as a few plain-text conventions into a Word file:
 *
 *   # Full name                     the first heading; plain lines under it are contact details
 *   ## Section
 *   ### Job title, Employer | Dates the part after the last " | " goes to the right margin
 *   - a bullet
 *   Any other line is a paragraph. **bold** and *italic* work inside a line.
 *
 * One column, standard fonts and real headings, which is also what the
 * software employers screen applications with reads most reliably.
 */

const FONT = 'Calibri';
/* A4 with 2 cm margins, in twentieths of a point. */
const PAGE_WIDTH = 11906;
const MARGIN = 1134;
const RIGHT_EDGE = PAGE_WIDTH - MARGIN * 2;

/** Half-points, as Word counts font sizes. */
const SIZE = { body: 21, name: 40, section: 23 };

function runs(line: string, base: { bold?: boolean; size?: number } = {}): TextRun[] {
  const parts = line.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean);
  return parts.map((part) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return new TextRun({ ...base, text: part.slice(2, -2), bold: true });
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return new TextRun({ ...base, text: part.slice(1, -1), italics: true });
    return new TextRun({ ...base, text: part });
  });
}

export async function resumeAsWord(resume: string): Promise<Buffer> {
  const paragraphs: Paragraph[] = [];
  /* Lines straight after the name are contact details, until the first blank line or heading. */
  let underName = false;

  for (const raw of resume.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      underName = false;
      continue;
    }
    if (/^# /.test(line)) {
      underName = true;
      paragraphs.push(
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 40 }, children: runs(line.slice(2).trim(), { bold: true, size: SIZE.name }) }),
      );
    } else if (/^## /.test(line)) {
      underName = false;
      paragraphs.push(
        new Paragraph({
          keepNext: true,
          spacing: { before: 220, after: 80 },
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, space: 2, color: '444444' } },
          children: runs(line.slice(3).trim().toUpperCase(), { bold: true, size: SIZE.section }),
        }),
      );
    } else if (/^### /.test(line)) {
      underName = false;
      const words = line.slice(4).trim();
      const split = words.lastIndexOf(' | ');
      paragraphs.push(
        new Paragraph({
          keepNext: true,
          spacing: { before: 120, after: 20 },
          tabStops: [{ type: TabStopType.RIGHT, position: RIGHT_EDGE }],
          children:
            split < 0
              ? runs(words, { bold: true })
              : [...runs(words.slice(0, split), { bold: true }), new TextRun({ children: [new Tab(), words.slice(split + 3)] })],
        }),
      );
    } else if (/^[-*•] /.test(line)) {
      underName = false;
      paragraphs.push(new Paragraph({ numbering: { reference: 'bullets', level: 0 }, spacing: { after: 20 }, children: runs(line.slice(2).trim()) }));
    } else if (underName) {
      paragraphs.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 20 }, children: runs(line) }));
    } else {
      paragraphs.push(new Paragraph({ spacing: { after: 60 }, children: runs(line) }));
    }
  }

  const document = new Document({
    styles: { default: { document: { run: { font: FONT, size: SIZE.body }, paragraph: { spacing: { line: 264 } } } } },
    numbering: {
      config: [
        {
          reference: 'bullets',
          levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 340, hanging: 200 } } } }],
        },
      ],
    },
    sections: [
      {
        properties: { page: { size: { width: PAGE_WIDTH, height: 16838 }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } } },
        children: paragraphs,
      },
    ],
  });
  return Packer.toBuffer(document);
}

/** A file name for a tailored résumé that every system accepts. */
export const resumeFileName = (company: string, role: string) =>
  `${`Resume - ${company} - ${role}`.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)}.docx`;
