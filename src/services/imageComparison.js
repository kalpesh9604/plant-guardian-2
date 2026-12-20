// Whole-frame color and exposure summaries. These do not segment leaves or measure growth.
export function summarizePixels(rgba, width, height) {
  if (rgba.length !== width * height * 4 || width < 1 || height < 1) throw new Error("Invalid image pixels.");
  let count = 0, green = 0, yellow = 0, brown = 0, dark = 0, bright = 0, edgeSum = 0, edges = 0, verticalSum = 0, verticalEdges = 0;
  const luminance = new Float64Array(width * height);
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
    count++;
    const light = (r + g + b) / 3;
    const pixel = i / 4;
    luminance[pixel] = light;
    if (pixel % width > 0 && rgba[i - 1] >= 128) { edgeSum += Math.abs(light - luminance[pixel - 1]); edges++; }
    if (pixel >= width && rgba[i - width * 4 + 3] >= 128) { verticalSum += Math.abs(light - luminance[pixel - width]); verticalEdges++; }
    if (light < 45) dark++;
    if (light > 220) bright++;
    if (g > r * 1.12 && g > b * 1.12) green++;
    else if (r > b * 1.3 && g > b * 1.3 && g > r * .85) yellow++;
    else if (r > g * 1.12 && g > b * 1.15 && light < 160) brown++;
  }
  const percent = value => count ? Math.round(value / count * 1000) / 10 : 0;
  return { pixels: count, green: percent(green), yellow: percent(yellow), brown: percent(brown),
    dark: percent(dark), bright: percent(bright), edgeContrast: edges ? Math.round(edgeSum / edges * 10) / 10 : 0,
    verticalContrast: verticalEdges ? Math.round(verticalSum / verticalEdges * 10) / 10 : 0 };
}

export async function summarizeImage(blob) {
  const image = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 256 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Image analysis is unavailable in this browser.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return summarizePixels(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  } finally { image.close(); }
}

export async function summarizeRegion(blob, region) {
  const image = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    const cropWidth = image.width * region.width / 100;
    const cropHeight = image.height * region.height / 100;
    const scale = Math.min(1, 256 / Math.max(cropWidth, cropHeight));
    canvas.width = Math.max(1, Math.round(cropWidth * scale));
    canvas.height = Math.max(1, Math.round(cropHeight * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Image analysis is unavailable in this browser.");
    context.drawImage(image, image.width * region.x / 100, image.height * region.y / 100,
      cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
    return summarizePixels(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  } finally { image.close(); }
}
