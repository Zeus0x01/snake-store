export class OcrUnavailableError extends Error {
  constructor(message = 'ocr unavailable') {
    super(message);
    this.name = 'OcrUnavailableError';
  }
}

export type OcrResult = { text: string; confidence: number };

/**
 * Runs local OCR (Arabic + English) with tesseract.js.
 * Errors surface as OcrUnavailableError with sanitized messages (never image bytes).
 */
export async function runOcrImage(buffer: Buffer): Promise<OcrResult> {
  if (!buffer || buffer.length === 0) {
    throw new OcrUnavailableError('empty image');
  }
  let worker: { recognize: (image: Buffer) => Promise<{ data?: { text?: unknown; confidence?: unknown } }>; terminate: () => Promise<unknown> } | null = null;
  try {
    const { createWorker } = await import('tesseract.js');
    worker = await createWorker(['ara', 'eng']);
    const { data } = await worker.recognize(buffer);
    return {
      text: String(data?.text || ''),
      confidence: Number(data?.confidence || 0),
    };
  } catch (error) {
    if (error instanceof OcrUnavailableError) throw error;
    const raw = error instanceof Error ? error.message || error.name : 'unknown error';
    const message = raw.replace(/\s+/g, ' ').trim().slice(0, 200) || 'unknown error';
    throw new OcrUnavailableError(`ocr failed: ${message}`);
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Ignore worker termination errors.
      }
    }
  }
}
