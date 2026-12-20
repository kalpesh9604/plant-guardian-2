// Local, deterministic color segmentation. Components are regions, not verified individual leaves.
export const BASELINE_VERSION = "color-components-v1";
export const VISION_VERSION = "color-components-v2";
export const MAX_PIXELS = 102400;

function validateImage(data, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width * height > MAX_PIXELS || !data || data.length !== width * height * 4) throw new Error("Invalid image dimensions or pixels.");
}
function validateMask(mask, size) {
  if (!Number.isInteger(size) || size < 1 || size > MAX_PIXELS || !mask || mask.length !== size ||
      Array.from(mask).some(v => v !== 0 && v !== 1))
    throw new Error("Mask must contain one binary value per pixel.");
}
function hsv(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { hue: (h * 60 + 360) % 360, saturation: max ? d / max : 0, value: max };
}
export function imageQuality(data, width, height) {
  validateImage(data, width, height);
  let n = 0, dark = 0, bright = 0, difference = 0, pairs = 0;
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    if (data[i + 3] < 128) continue;
    const light = (data[i] + data[i + 1] + data[i + 2]) / 3;
    n++;
    if (light < 45) dark++;
    if (light > 220) bright++;
    for (const q of [p % width ? p - 1 : -1, p >= width ? p - width : -1]) {
      if (q < 0 || data[q * 4 + 3] < 128) continue;
      const j = q * 4;
      difference += Math.abs(light - (data[j] + data[j + 1] + data[j + 2]) / 3); pairs++;
    }
  }
  const darkFraction = n ? dark / n : 0, brightFraction = n ? bright / n : 0;
  const contrast = pairs ? difference / pairs : 0;
  const flags = [];
  if (!n) flags.push("No opaque pixels");
  if (darkFraction > .35) flags.push("Low exposure");
  if (brightFraction > .35) flags.push("High exposure");
  if (contrast < 2) flags.push("Low local contrast");
  return { darkFraction, brightFraction, contrast, flags };
}

export function maskRegions(mask, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error("Invalid mask dimensions.");
  validateMask(mask, width * height);
  const labels = new Int32Array(mask.length), regions = [], queue = new Int32Array(mask.length);
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p] || labels[p]) continue;
    const id = regions.length + 1;
    let head = 0, tail = 0, minX = width, minY = height, maxX = 0, maxY = 0, perimeter = 0;
    queue[tail++] = p; labels[p] = id;
    while (head < tail) {
      const q = queue[head++], x = q % width, y = Math.floor(q / width);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      for (const [dx, dy] of [[-1,0],[1,0],[0,-1],[0,1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || !mask[ny * width + nx]) perimeter++;
      }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (mask[next] && !labels[next]) { labels[next] = id; queue[tail++] = next; }
      }
    }
    regions.push({ id, area: tail, x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1, perimeter });
  }
  return { labels, regions };
}

// User supplies two points in one connected region. Geodesic distance partitions
// its visible pixels; hidden boundaries and overlapping leaf shapes remain unknown.
export function splitRegion(labels, width, height, regionId, seeds) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width * height > MAX_PIXELS || !labels || labels.length !== width * height ||
      !Number.isInteger(regionId) || regionId < 1 || !Array.isArray(seeds) || seeds.length !== 2 ||
      seeds.some(p => !p || !Number.isInteger(p.x) || !Number.isInteger(p.y) ||
        p.x < 0 || p.y < 0 || p.x >= width || p.y >= height || labels[p.y*width+p.x] !== regionId))
    throw new Error("Choose two points in the same region.");
  const a = seeds[0].y*width+seeds[0].x, b = seeds[1].y*width+seeds[1].x;
  if (a === b) throw new Error("Choose two distinct points.");
  const next = Int32Array.from(labels), newId = next.reduce((max, v) => Math.max(max, v), 0) + 1;
  const owner = new Uint8Array(labels.length), queue = new Int32Array(labels.length);
  let head = 0, tail = 0;
  owner[a] = 1; owner[b] = 2; queue[tail++] = a; queue[tail++] = b;
  while (head < tail) {
    const p = queue[head++], x = p % width, y = Math.floor(p / width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x+dx, ny = y+dy, n = ny*width+nx;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || labels[n] !== regionId || owner[n]) continue;
      owner[n] = owner[p]; queue[tail++] = n;
    }
  }
  for (let p = 0; p < labels.length; p++) if (owner[p] === 2) next[p] = newId;
  const stats = new Map();
  for (let p = 0; p < next.length; p++) {
    const id = next[p]; if (!id) continue;
    const x = p % width, y = Math.floor(p / width);
    const s = stats.get(id) || { id, area: 0, x, y, maxX: x, maxY: y, perimeter: 0 };
    s.area++; s.x = Math.min(s.x,x); s.y = Math.min(s.y,y); s.maxX = Math.max(s.maxX,x); s.maxY = Math.max(s.maxY,y);
    for (const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]) {
      const nx = x+dx, ny = y+dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || next[ny*width+nx] !== id) s.perimeter++;
    }
    stats.set(id, s);
  }
  const regions = [...stats.values()].map(({ maxX, maxY, ...s }) => ({ ...s, width: maxX-s.x+1, height: maxY-s.y+1 }));
  return { labels: next, regions };
}

export function segmentLeavesV1(data, width, height) {
  validateImage(data, width, height);
  const size = width * height, raw = new Uint8Array(size), mask = new Uint8Array(size);
  for (let p = 0; p < size; p++) {
    const i = p * 4, { hue, saturation, value } = hsv(data[i], data[i+1], data[i+2]);
    if (data[i+3] >= 128 && hue >= 35 && hue <= 165 && saturation >= .18 && value >= 40) raw[p] = 1;
  }
  for (let p = 0; p < size; p++) {
    const x = p % width, y = Math.floor(p / width);
    let count = 0, neighbors = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < width && ny < height) { neighbors++; count += raw[ny * width + nx]; }
    }
    if (count >= Math.ceil(neighbors * .55) || (raw[p] && count >= Math.ceil(neighbors * .4))) mask[p] = 1;
  }
  const components = maskRegions(mask, width, height);
  const minimum = Math.max(8, Math.ceil(size * .0015));
  const keep = new Set(components.regions.filter(r => r.area >= minimum).map(r => r.id));
  for (let p = 0; p < size; p++) if (!keep.has(components.labels[p])) mask[p] = 0;
  const result = maskRegions(mask, width, height), quality = imageQuality(data, width, height);
  const coverage = mask.reduce((sum, v) => sum + v, 0) / size;
  const warnings = [...quality.flags];
  if (!result.regions.length) warnings.push("No color regions detected");
  if (coverage > .65) warnings.push("Large foreground area may include background");
  if (result.regions.length === 1) warnings.push("Touching or overlapping leaves may be merged");
  // Ordinal review priority only. This is not a probability of correctness.
  const review = !result.regions.length || quality.flags.length >= 2 ? "High" : warnings.length ? "Medium" : "Low";
  return { mask, ...result, quality, coverage, warnings, review, version: BASELINE_VERSION };
}

// Retain the original detector as a benchmark. Recover small enclosed yellow or
// brown patches only when surrounded by detected foreground. Transparent,
// neutral and large gaps remain unfilled because they may be holes or background.
export function segmentLeaves(data, width, height) {
  validateImage(data, width, height);
  const quality = imageQuality(data, width, height);
  let working = data, adjusted = false;
  if (quality.darkFraction > .35) {
    const histogram = new Uint32Array(256);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i+3] < 128) continue;
      histogram[Math.max(data[i], data[i+1], data[i+2])]++; count++;
    }
    let level = 0, cumulative = 0;
    while (level < 255 && cumulative < count * .9) cumulative += histogram[level++];
    if (count && level >= 12 && level < 70) {
      const gain = Math.min(3.5, 110 / level);
      working = Uint8ClampedArray.from(data);
      for (let i = 0; i < working.length; i += 4)
        for (let c = 0; c < 3; c++) working[i+c] = Math.min(255, data[i+c] * gain);
      adjusted = true;
    }
  }
  const baseline = segmentLeavesV1(working, width, height);
  const mask = Uint8Array.from(baseline.mask), size = mask.length;
  const visited = new Uint8Array(size), queue = new Int32Array(size);
  const limit = Math.max(3, Math.floor(size * .005));
  for (let p = 0; p < size; p++) {
    if (mask[p] || visited[p]) continue;
    let head = 0, tail = 0, boundary = false, colored = 0;
    visited[p] = 1; queue[tail++] = p;
    while (head < tail) {
      const q = queue[head++], x = q % width, y = Math.floor(q / width), i = q * 4;
      if (!x || !y || x === width-1 || y === height-1) boundary = true;
      const { hue, saturation, value } = hsv(working[i], working[i+1], working[i+2]);
      if (working[i+3] >= 128 && hue >= 10 && hue < 70 && saturation >= .18 && value >= 40) colored++;
      for (const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]) {
        const nx = x+dx, ny = y+dy, n = ny*width+nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || mask[n] || visited[n]) continue;
        visited[n] = 1; queue[tail++] = n;
      }
    }
    if (!boundary && tail <= limit && colored === tail) {
      for (let j = 0; j < tail; j++) mask[queue[j]] = 1;
    }
  }
  const result = maskRegions(mask, width, height);
  const coverage = mask.reduce((sum, v) => sum + v, 0) / size;
  const warnings = [...quality.flags];
  if (adjusted) warnings.push("Low exposure adjustment applied; inspect the mask");
  if (!result.regions.length) warnings.push("No color regions detected");
  if (coverage > .65) warnings.push("Large foreground area may include background");
  if (result.regions.length === 1) warnings.push("Touching or overlapping leaves may be merged");
  const review = adjusted || !result.regions.length || quality.flags.length >= 2 ? "High" : warnings.length ? "Medium" : "Low";
  return { ...baseline, mask, ...result, quality, coverage, warnings, review, version: VISION_VERSION };
}

export function analyzeRegion(data, width, height, labels, region) {
  validateImage(data, width, height);
  if (!labels || labels.length !== width * height || !region) throw new Error("Invalid region.");
  let area = 0, green = 0, yellow = 0, brown = 0, gradient = 0, pairs = 0;
  const spots = new Uint8Array(width * height);
  for (let p = 0; p < labels.length; p++) {
    if (labels[p] !== region.id) continue;
    const i = p * 4, { hue, saturation, value } = hsv(data[i], data[i+1], data[i+2]);
    area++;
    if (saturation >= .18 && value >= 40) {
      if (hue >= 70 && hue <= 165) green++;
      else if (hue >= 35 && hue < 70) { yellow++; spots[p] = 1; }
      else if (hue >= 10 && hue < 35) { brown++; spots[p] = 1; }
    }
    for (const q of [p % width ? p - 1 : -1, p >= width ? p - width : -1]) {
      if (q < 0 || labels[q] !== region.id) continue;
      const j = q * 4;
      gradient += Math.abs((data[i]+data[i+1]+data[i+2]-data[j]-data[j+1]-data[j+2])/3); pairs++;
    }
  }
  const spotClusters = maskRegions(spots, width, height).regions.filter(r => r.area >= 3).length;
  // Enclosed background pixels can be holes, occlusion or segmentation gaps.
  const { x, y, width: bw, height: bh } = region;
  const visited = new Uint8Array(bw * bh), queue = new Int32Array(bw * bh);
  let holes = 0, holePixels = 0;
  for (let p = 0; p < visited.length; p++) {
    const px = p % bw, py = Math.floor(p / bw);
    if (visited[p] || labels[(y+py)*width+x+px] === region.id) continue;
    let head = 0, tail = 0, boundary = false;
    visited[p] = 1; queue[tail++] = p;
    while (head < tail) {
      const q = queue[head++], qx = q % bw, qy = Math.floor(q / bw);
      if (!qx || !qy || qx === bw-1 || qy === bh-1) boundary = true;
      for (const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]) {
        const nx = qx+dx, ny = qy+dy, n = ny*bw+nx;
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh || visited[n] || labels[(y+ny)*width+x+nx] === region.id) continue;
        visited[n] = 1; queue[tail++] = n;
      }
    }
    if (!boundary && tail >= 3) { holes++; holePixels += tail; }
  }
  return { area, green: area ? green / area : 0, yellow: area ? yellow / area : 0, brown: area ? brown / area : 0,
    texture: pairs ? gradient / pairs : 0, perimeter: region.perimeter,
    spotClusters, holes, holePixels, aspectRatio: bw / bh,
    boxFill: area / (region.width * region.height), bounds: { x: region.x, y: region.y, width: region.width, height: region.height } };
}

export function paintMask(mask, width, height, x, y, radius, value) {
  return paintLine(mask, width, height, { x, y }, { x, y }, radius, value);
}

export function paintLine(mask, width, height, from, to, radius, value) {
  validateMask(mask, width * height);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      ![from?.x,from?.y,to?.x,to?.y,radius].every(Number.isFinite) ||
      [from,to].some(p => p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) ||
      radius < 1 || radius > 40 || ![0,1].includes(value)) throw new Error("Invalid brush.");
  const next = Uint8Array.from(mask);
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x-from.x, to.y-from.y) / Math.max(1, radius/2)));
  for (let step = 0; step <= steps; step++) {
    const x = from.x + (to.x-from.x)*step/steps, y = from.y + (to.y-from.y)*step/steps;
    for (let py = Math.max(0, Math.floor(y-radius)); py <= Math.min(height-1, Math.ceil(y+radius)); py++)
      for (let px = Math.max(0, Math.floor(x-radius)); px <= Math.min(width-1, Math.ceil(x+radius)); px++)
        if ((px-x)**2 + (py-y)**2 <= radius**2) next[py*width+px] = value;
  }
  return next;
}

export function maskMetrics(prediction, truth) {
  validateMask(prediction, truth.length); validateMask(truth, prediction.length);
  let tp = 0, fp = 0, fn = 0;
  for (let i = 0; i < truth.length; i++) {
    if (prediction[i] && truth[i]) tp++;
    else if (prediction[i]) fp++;
    else if (truth[i]) fn++;
  }
  const ratio = (a,b) => b ? a / b : null;
  return { tp, fp, fn, iou: ratio(tp, tp+fp+fn), dice: ratio(2*tp, 2*tp+fp+fn),
    precision: ratio(tp, tp+fp), recall: ratio(tp, tp+fn) };
}

export function encodeMask(mask) {
  const runs = [];
  for (const value of mask) {
    const last = runs.at(-1);
    if (last && last[0] === value) last[1]++;
    else runs.push([value, 1]);
  }
  return runs;
}
export function decodeMask(runs, size) {
  if (!Array.isArray(runs) || !Number.isInteger(size) || size < 1 || size > MAX_PIXELS) throw new Error("Invalid mask encoding.");
  const mask = new Uint8Array(size);
  let offset = 0;
  for (const run of runs) {
    if (!Array.isArray(run) || run.length !== 2 || ![0,1].includes(run[0]) || !Number.isInteger(run[1]) || run[1] < 1 || offset + run[1] > size)
      throw new Error("Invalid mask encoding.");
    mask.fill(run[0], offset, offset + run[1]); offset += run[1];
  }
  if (offset !== size) throw new Error("Mask size does not match image.");
  return mask;
}
