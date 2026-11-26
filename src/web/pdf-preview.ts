import { GlobalWorkerOptions, getDocument, type PDFDocumentLoadingTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
GlobalWorkerOptions.workerSrc = workerUrl;
let sequence = 0;
let current: PDFDocumentLoadingTask | undefined;
export async function renderPdf(bytes: Uint8Array, canvas: HTMLCanvasElement) {
  const revision = ++sequence;
  const previous = current;
  current = undefined;
  if (previous) await previous.destroy().catch(() => {});
  if (revision !== sequence || !canvas.isConnected) return;
  const loading = getDocument({ data: bytes.slice(), useWasm: false, disableWorkerRendering: true });
  current = loading;
  const pdf = await loading.promise;
  if (revision !== sequence || !canvas.isConnected) return;
  const page = await pdf.getPage(1);
  const natural = page.getViewport({ scale: 1 });
  const width = canvas.parentElement?.clientWidth || 330;
  const viewport = page.getViewport({ scale: width / natural.width * Math.min(devicePixelRatio || 1, 2) });
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
}
