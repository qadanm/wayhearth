import { createExportSvg, renderPdf } from "./visual.ts";
import { exportCopy } from "../i18n/export-messages.ts";

async function loadFont(name) {
  const response = await fetch(name.startsWith("/ui/locale-font/") ? name : `/export-fonts/${name}`);
  if (!response.ok) throw new Error("Export font unavailable");
  return response.arrayBuffer();
}

async function toPng({ width, height, svg }) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    const loaded = new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
    });
    image.src = url;
    await loaded;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable");
    context.drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG export failed")), "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareItineraryFile(snapshot, format) {
  const fileBase = snapshot.fileBase ?? exportCopy(snapshot.locale).fileBase;
  if (format === "pdf") {
    const bytes = await renderPdf(snapshot, loadFont);
    return new File([bytes], `${fileBase}.pdf`, { type: "application/pdf" });
  }
  if (format === "png") {
    const png = await toPng(await createExportSvg(snapshot, loadFont));
    return new File([png], `${fileBase}.png`, { type: "image/png" });
  }
  throw new Error("Unknown export format");
}
