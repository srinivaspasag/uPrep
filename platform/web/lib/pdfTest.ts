// Create Test → "From a question paper (PDF)": the test settings chosen on
// Create Test travel to Bulk Import (sessionStorage), where every question
// cut from the faculty-verified PDF is ticked; the ticked ones are imported,
// published and made into the test in one go.

export const PDF_TEST_KEY = "uprep.testFromPdf";

export type PdfTestSettings = {
  name: string;
  code: string;
  category: string;
  durationMin: number;
  password: string;
  resultVisibility: string;
  enablePartialMarks: boolean;
  enableSectionLocking: boolean;
  autoResumeTest: boolean;
  folderId: string | null;
  backHref: string;
};

export function readPdfTestSettings(): PdfTestSettings | null {
  try {
    const raw = sessionStorage.getItem(PDF_TEST_KEY);
    return raw ? (JSON.parse(raw) as PdfTestSettings) : null;
  } catch {
    return null;
  }
}
