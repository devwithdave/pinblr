import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function renderPdfPageToCanvas(
  url: string,
  pageNum: number,
  canvas: HTMLCanvasElement,
  targetWidth = 1000
): Promise<{ numPages: number; width: number; height: number }> {
  const loadingTask = pdfjsLib.getDocument(url);
  const pdf = await loadingTask.promise;
  const clampedPage = Math.max(1, Math.min(pageNum, pdf.numPages));
  const page = await pdf.getPage(clampedPage);
  const viewport1 = page.getViewport({ scale: 1 });
  const scale = targetWidth / viewport1.width;
  const viewport = page.getViewport({ scale });

  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  await page.render({ canvasContext: ctx, viewport }).promise;
  return {
    numPages: pdf.numPages,
    width: canvas.width,
    height: canvas.height,
  };
}

export async function generatePdfFirstPageBase64(
  url: string
): Promise<{ base64Png: string; width: number; height: number }> {
  const canvas = document.createElement("canvas");
  const { width, height } = await renderPdfPageToCanvas(url, 1, canvas, 480);
  return {
    base64Png: canvas.toDataURL("image/png"),
    width,
    height,
  };
}

export async function generateVideoFrameBase64(
  url: string
): Promise<{ base64Png: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";

    const cleanup = () => {
      video.removeAttribute("src");
      video.load();
    };

    video.onloadeddata = () => {
      video.currentTime = Math.min(0.25, video.duration ? video.duration * 0.1 : 0);
    };

    video.onseeked = () => {
      try {
        const w = video.videoWidth || 480;
        const h = video.videoHeight || 270;
        const scale = w > 480 ? 480 / w : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas context missing");
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const base64Png = canvas.toDataURL("image/png");
        cleanup();
        resolve({ base64Png, width: w, height: h });
      } catch (e) {
        cleanup();
        reject(e);
      }
    };

    video.onerror = () => {
      cleanup();
      reject(new Error("Failed to load video frame"));
    };

    video.src = url;
  });
}
