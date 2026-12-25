export class OcrUnavailableError extends Error {}

export type OcrResult = { text: string; confidence: number };

export async function runOcrImage(buffer: Buffer): Promise<OcrResult> {
  if (!buffer || buffer.length === 0) {
    throw new OcrUnavailableError('empty image');
  }
  try {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker(['ara', 'eng']);
    try {
      const { data } = await worker.recognize(buffer);
      return { text: String(data?.text || ''), confidence: Number(data?.confidence || 0) };
    } finally {
      try { await worker.terminate(); } catch { /* ignore */ }
    }
  } catch (e) {
    throw new OcrUnavailableError(e instanceof Error ? e.message : 'ocr unavailable');
  }
}