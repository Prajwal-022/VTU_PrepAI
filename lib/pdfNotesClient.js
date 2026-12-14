"use client";

// Browser helper using pdfjs-dist to count PDF pages and crop figure bounding boxes to PNG blobs.

let pdfjsLibPromise = null;

async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import("pdfjs-dist").then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      return mod;
    });
  }
  return pdfjsLibPromise;
}

async function toSafeUint8Array(fileOrArrayBuffer) {
  const buf =
    fileOrArrayBuffer instanceof ArrayBuffer
      ? fileOrArrayBuffer
      : await fileOrArrayBuffer.arrayBuffer();
  // Always clone so the pdf.js worker transferring the buffer never detaches the caller's copy.
  return new Uint8Array(buf.slice(0));
}

export async function getPdfPageCount(fileOrArrayBuffer) {
  const pdfjs = await getPdfJs();
  const data = await toSafeUint8Array(fileOrArrayBuffer);
  const loadingTask = pdfjs.getDocument({ data });
  try {
    const doc = await loadingTask.promise;
    return doc.numPages;
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Extract selectable text from PDF pages directly in the browser (instant fallback for text PDFs).
 */
export async function extractPdfPagesText(fileOrArrayBuffer, pageStart, pageEnd) {
  const pdfjs = await getPdfJs();
  const data = await toSafeUint8Array(fileOrArrayBuffer);
  const loadingTask = pdfjs.getDocument({ data });
  try {
    const doc = await loadingTask.promise;
    const end = Math.min(doc.numPages, pageEnd);
    const pages = [];
    for (let p = Math.max(1, pageStart); p <= end; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const text = tc.items
        .map((it) => ("str" in it ? it.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      pages.push({ page_number: p, text });
    }
    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Render a specific PDF page and crop the normalized bbox ({ x, y, width, height })
 * (supports both 0..100 percentages and Gemini's 0..1000 normalized coordinates)
 * into a PNG Blob.
 */
export async function cropPdfPageRegion({
  fileOrArrayBuffer,
  pageNumber,
  bbox,
  scale = 2,
}) {
  const pdfjs = await getPdfJs();
  const data = await toSafeUint8Array(fileOrArrayBuffer);
  const loadingTask = pdfjs.getDocument({ data });

  try {
    const doc = await loadingTask.promise;
    const safePage = Math.max(1, Math.min(pageNumber, doc.numPages));
    const page = await doc.getPage(safePage);
    const viewport = page.getViewport({ scale });

    const fullCanvas = document.createElement("canvas");
    fullCanvas.width = Math.floor(viewport.width);
    fullCanvas.height = Math.floor(viewport.height);
    const fullCtx = fullCanvas.getContext("2d");
    fullCtx.fillStyle = "#ffffff";
    fullCtx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);

    await page.render({
      canvas: fullCanvas,
      canvasContext: fullCtx,
      viewport,
      background: "#ffffff",
    }).promise;

    const rawX = Number(bbox?.x ?? 5);
    const rawY = Number(bbox?.y ?? 5);
    const rawW = Number(bbox?.width ?? 90);
    const rawH = Number(bbox?.height ?? 35);

    const isThousandScale =
      rawX > 100 ||
      rawY > 100 ||
      rawW > 100 ||
      rawH > 100 ||
      rawX + rawW > 105 ||
      rawY + rawH > 105;
    const denom = isThousandScale ? 1000 : 100;

    // Normalize to 0..1 with slight padding so diagram borders/captions stay intact
    const xPct = Math.max(0, rawX / denom - 0.01);
    const yPct = Math.max(0, rawY / denom - 0.01);
    const wPct = Math.min(1 - xPct, rawW / denom + 0.02);
    const hPct = Math.min(1 - yPct, rawH / denom + 0.02);

    const xPx = Math.max(0, Math.floor(xPct * fullCanvas.width));
    const yPx = Math.max(0, Math.floor(yPct * fullCanvas.height));
    const wPx = Math.max(
      40,
      Math.min(fullCanvas.width - xPx, Math.floor(wPct * fullCanvas.width))
    );
    const hPx = Math.max(
      40,
      Math.min(fullCanvas.height - yPx, Math.floor(hPct * fullCanvas.height))
    );

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = wPx;
    cropCanvas.height = hPx;
    const cropCtx = cropCanvas.getContext("2d");
    cropCtx.fillStyle = "#ffffff";
    cropCtx.fillRect(0, 0, wPx, hPx);
    cropCtx.drawImage(fullCanvas, xPx, yPx, wPx, hPx, 0, 0, wPx, hPx);

    return await new Promise((resolve, reject) => {
      cropCanvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Canvas failed to encode PNG"));
      }, "image/png");
    });
  } finally {
    await loadingTask.destroy();
  }
}
