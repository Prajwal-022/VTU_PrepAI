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

export async function getPdfPageCount(fileOrArrayBuffer) {
  const pdfjs = await getPdfJs();
  const data =
    fileOrArrayBuffer instanceof ArrayBuffer
      ? fileOrArrayBuffer
      : await fileOrArrayBuffer.arrayBuffer();
  const doc = await pdfjs.getDocument({ data }).promise;
  const numPages = doc.numPages;
  await doc.destroy();
  return numPages;
}

/**
 * Render a specific PDF page and crop the normalized percentage bbox ({ x, y, width, height })
 * into a PNG Blob.
 */
export async function cropPdfPageRegion({
  fileOrArrayBuffer,
  pageNumber,
  bbox,
  scale = 2,
}) {
  const pdfjs = await getPdfJs();
  const data =
    fileOrArrayBuffer instanceof ArrayBuffer
      ? fileOrArrayBuffer
      : await fileOrArrayBuffer.arrayBuffer();

  const doc = await pdfjs.getDocument({ data }).promise;
  try {
    const safePage = Math.max(1, Math.min(pageNumber, doc.numPages));
    const page = await doc.getPage(safePage);
    const viewport = page.getViewport({ scale });

    const fullCanvas = document.createElement("canvas");
    fullCanvas.width = Math.floor(viewport.width);
    fullCanvas.height = Math.floor(viewport.height);
    const fullCtx = fullCanvas.getContext("2d");

    await page.render({ canvasContext: fullCtx, viewport }).promise;

    const xPx = Math.max(0, Math.floor(((bbox?.x ?? 5) / 100) * fullCanvas.width));
    const yPx = Math.max(0, Math.floor(((bbox?.y ?? 5) / 100) * fullCanvas.height));
    const wPx = Math.max(
      40,
      Math.min(
        fullCanvas.width - xPx,
        Math.floor(((bbox?.width ?? 90) / 100) * fullCanvas.width)
      )
    );
    const hPx = Math.max(
      40,
      Math.min(
        fullCanvas.height - yPx,
        Math.floor(((bbox?.height ?? 35) / 100) * fullCanvas.height)
      )
    );

    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = wPx;
    cropCanvas.height = hPx;
    const cropCtx = cropCanvas.getContext("2d");
    cropCtx.drawImage(fullCanvas, xPx, yPx, wPx, hPx, 0, 0, wPx, hPx);

    return await new Promise((resolve, reject) => {
      cropCanvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Canvas failed to encode PNG"));
      }, "image/png");
    });
  } finally {
    await doc.destroy();
  }
}
