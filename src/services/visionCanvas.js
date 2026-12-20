import { MAX_PIXELS } from "./leafVision";

export async function readLocalImage(blob) {
  if (!(blob instanceof Blob) || !["image/png", "image/jpeg", "image/webp"].includes(blob.type) || blob.size > 10 * 1024 * 1024)
    throw new Error("Choose a JPG, PNG or WEBP image up to 10 MB.");
  let bitmap;
  try { bitmap = await createImageBitmap(blob); }
  catch { throw new Error("This image could not be decoded. Try another file."); }
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width > 12000 || bitmap.height > 12000 || bitmap.width * bitmap.height > 60000000)
      throw new Error("Image dimensions are too large.");
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)), 640 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.floor(bitmap.width * scale)), height = Math.max(1, Math.floor(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas analysis is unavailable.");
    ctx.drawImage(bitmap, 0, 0, width, height);
    return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
  } finally { bitmap.close(); }
}

export function drawVision(canvas, image, labels, selected, overlay) {
  if (!canvas || !image) return;
  canvas.width = image.width; canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const pixels = new Uint8ClampedArray(image.rgba);
  if (overlay) for (let p = 0; p < labels.length; p++) {
    if (!labels[p]) continue;
    const i = p * 4, active = labels[p] === selected;
    pixels[i] = pixels[i] * .55 + (active ? 255 : 25) * .45;
    pixels[i+1] = pixels[i+1] * .55 + (active ? 180 : 225) * .45;
    pixels[i+2] = pixels[i+2] * .55 + 85 * .45;
  }
  ctx.putImageData(new ImageData(pixels, image.width, image.height), 0, 0);
}

export async function readBinaryMask(file, width, height) {
  if (!(file instanceof Blob) || file.type !== "image/png" || file.size > 10 * 1024 * 1024)
    throw new Error("Choose a binary PNG mask up to 10 MB.");
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error("Mask could not be decoded."); }
  try {
    if (bitmap.width !== width || bitmap.height !== height) throw new Error("Mask dimensions must match the analysis image.");
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas analysis is unavailable.");
    ctx.drawImage(bitmap, 0, 0);
    const rgba = ctx.getImageData(0, 0, width, height).data, mask = new Uint8Array(width * height);
    for (let p = 0; p < mask.length; p++) {
      const i = p*4, v = rgba[i];
      if ((v !== 0 && v !== 255) || rgba[i+1] !== v || rgba[i+2] !== v || rgba[i+3] !== 255)
        throw new Error("Mask must contain only opaque black and white pixels.");
      mask[p] = v ? 1 : 0;
    }
    return mask;
  } finally { bitmap.close(); }
}

export function maskPng(mask, width, height) {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas analysis is unavailable.");
  const pixels = ctx.createImageData(width, height);
  for (let p = 0; p < mask.length; p++) {
    const i = p*4, v = mask[p] ? 255 : 0;
    pixels.data.set([v,v,v,255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}
