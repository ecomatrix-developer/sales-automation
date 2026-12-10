import "server-only";

/** Plain text from PDF, Word, text, Markdown or CSV uploads. */
export async function extractText(file: File): Promise<string> {
  if (file.size > 4 * 1024 * 1024) throw new Error("Files up to 4 MB are supported.");
  const name = file.name.toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith(".pdf")) {
    const { extractText: pdf, getDocumentProxy } = await import("unpdf");
    const { text } = await pdf(await getDocumentProxy(bytes), { mergePages: true });
    return text;
  }
  if (name.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    return (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
  }
  if (/\.(txt|md|csv)$/.test(name)) return new TextDecoder().decode(bytes);
  throw new Error("Upload a PDF, DOCX, TXT, MD or CSV file.");
}
