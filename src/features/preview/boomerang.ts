import { GIFEncoder, quantize } from 'gifenc';
import type { Template } from '@/types';
import { renderTemplate } from '@/features/template/canvasRenderer';

/**
 * Buat urutan maju-mundur (forward-backward bounce) ala Boomerang Instagram:
 * [0, 1, 2, 3] -> [0, 1, 2, 3, 2, 1]
 */
export function makeBounceSequence<T>(frames: T[]): T[] {
  if (frames.length <= 1) return frames;
  const reversed = [...frames.slice(1, -1)].reverse();
  return [...frames, ...reversed];
}

/**
 * Helper untuk load HTMLImageElement dari dataUrl / src
 */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Hitung dimensi HD berdasarkan sisi pendek agar template strip vertikal (1:3)
 * tidak terjepit menjadi sempit/burik.
 */
function calcHdDimensions(
  srcW: number,
  srcH: number,
  targetShortSide: number,
  maxLongSide: number,
  maxPixels = Infinity,
  evenDims = false
): { width: number; height: number } {
  const shortSide = Math.max(1, Math.min(srcW, srcH));
  const longSide = Math.max(1, Math.max(srcW, srcH));

  let scale = Math.min(1, targetShortSide / shortSide, maxLongSide / longSide);
  let width = Math.max(1, Math.round(srcW * scale));
  let height = Math.max(1, Math.round(srcH * scale));

  if (width * height > maxPixels) {
    const pxScale = Math.sqrt(maxPixels / (width * height));
    width = Math.max(1, Math.round(width * pxScale));
    height = Math.max(1, Math.round(height * pxScale));
  }

  if (evenDims) {
    if (width % 2 !== 0) width = Math.max(2, width - 1);
    if (height % 2 !== 0) height = Math.max(2, height - 1);
  }

  return { width, height };
}

/**
 * Mapping RGBA ke palette 256-warna dengan Sierra-Lite error-diffusion dithering
 * dan RGB565 cache agar gradien kulit halus tanpa banding/burik, sementara teks & border tetap tajam.
 */
function applyPaletteDithered(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  palette: number[][]
): Uint8Array {
  const len = width * height;
  const index = new Uint8Array(len);
  const cache = new Int16Array(65536).fill(-1);

  // Buffer error untuk baris saat ini dan baris berikutnya (RGB)
  let errCurr = new Int16Array((width + 2) * 3);
  let errNext = new Int16Array((width + 2) * 3);

  const findNearest = (r: number, g: number, b: number): number => {
    const key = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
    const cached = cache[key];
    if (cached !== -1) return cached;

    let bestIdx = 0;
    let bestDist = 1e9;
    for (let i = 0; i < palette.length; i++) {
      const p = palette[i];
      const dr = r - p[0];
      const dist1 = dr * dr;
      if (dist1 >= bestDist) continue;
      const dg = g - p[1];
      const dist2 = dist1 + dg * dg;
      if (dist2 >= bestDist) continue;
      const db = b - p[2];
      const dist = dist2 + db * db;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    cache[key] = bestIdx;
    return bestIdx;
  };

  for (let y = 0; y < height; y++) {
    errNext.fill(0);
    const rowOffset = y * width;

    for (let x = 0; x < width; x++) {
      const pos = rowOffset + x;
      const rgbaIdx = pos * 4;
      const eIdx = (x + 1) * 3;

      let r = rgba[rgbaIdx] + errCurr[eIdx];
      let g = rgba[rgbaIdx + 1] + errCurr[eIdx + 1];
      let b = rgba[rgbaIdx + 2] + errCurr[eIdx + 2];

      r = r < 0 ? 0 : r > 255 ? 255 : r;
      g = g < 0 ? 0 : g > 255 ? 255 : g;
      b = b < 0 ? 0 : b > 255 ? 255 : b;

      const idx = findNearest(r, g, b);
      index[pos] = idx;

      const p = palette[idx];
      let er = r - p[0];
      let eg = g - p[1];
      let eb = b - p[2];

      // Jangan sebarkan noise jika warna sudah sangat akurat (mis. background putih/hitam solid)
      if (er * er + eg * eg + eb * eb > 12) {
        // Batasi error agar tidak merembes di tepian kontras tinggi
        er = er < -36 ? -36 : er > 36 ? 36 : er;
        eg = eg < -36 ? -36 : eg > 36 ? 36 : eg;
        eb = eb < -36 ? -36 : eb > 36 ? 36 : eb;

        // Sierra-Lite: 1/2 kanan, 1/4 bawah-kiri, 1/4 bawah
        const rightIdx = (x + 2) * 3;
        errCurr[rightIdx] += er >> 1;
        errCurr[rightIdx + 1] += eg >> 1;
        errCurr[rightIdx + 2] += eb >> 1;

        const downLeftIdx = x * 3;
        errNext[downLeftIdx] += er >> 2;
        errNext[downLeftIdx + 1] += eg >> 2;
        errNext[downLeftIdx + 2] += eb >> 2;

        errNext[eIdx] += er >> 2;
        errNext[eIdx + 1] += eg >> 2;
        errNext[eIdx + 2] += eb >> 2;
      }
    }

    const tmp = errCurr;
    errCurr = errNext;
    errNext = tmp;
  }

  return index;
}

/**
 * Render urutan frame Live Photo Strip HD (seluruh strip bergerak bersamaan)
 */
export async function generateStripBoomerangFrames(
  template: Template,
  bursts: string[][],
  fallbackPhotos: string[],
  onProgress?: (percent: number) => void
): Promise<string[]> {
  const targetCount = template.photoCount || fallbackPhotos.length || 3;

  // Render di outputScale 2 agar ketajaman strip sama persis dengan foto PNG utama
  const renderScale = 2;

  // Cari panjang burst maksimum dari semua slot
  let maxBurstLen = 0;
  for (let s = 0; s < targetCount; s++) {
    const b = bursts[s];
    if (b && b.length > maxBurstLen) {
      maxBurstLen = b.length;
    }
  }

  // Kalau tidak ada burst sama sekali, buat fallback loop dari fallbackPhotos
  if (maxBurstLen <= 1) {
    if (fallbackPhotos.length >= 2) {
      const loopFrames: string[] = [];
      for (let offset = 0; offset < fallbackPhotos.length; offset++) {
        const rotated = Array.from({ length: targetCount }, (_, i) => fallbackPhotos[(i + offset) % fallbackPhotos.length]);
        loopFrames.push(await renderTemplate(template, rotated, renderScale));
      }
      return makeBounceSequence(loopFrames);
    }
    const single = await renderTemplate(template, fallbackPhotos, renderScale);
    return [single];
  }

  const rawFrames: string[] = [];

  for (let f = 0; f < maxBurstLen; f++) {
    // Kumpulkan frame ke-f untuk setiap slot
    const slotPhotosForFrame: string[] = [];
    for (let s = 0; s < targetCount; s++) {
      const slotBurst = bursts[s];
      if (slotBurst && slotBurst.length > 0) {
        // Ambil frame ke-f atau frame terakhir kalau burst slot ini lebih pendek
        const frameIdx = Math.min(f, slotBurst.length - 1);
        slotPhotosForFrame.push(slotBurst[frameIdx]);
      } else {
        slotPhotosForFrame.push(fallbackPhotos[s] || fallbackPhotos[0]);
      }
    }

    const rendered = await renderTemplate(template, slotPhotosForFrame, renderScale);
    rawFrames.push(rendered);

    if (onProgress) {
      onProgress(Math.round(((f + 1) / maxBurstLen) * 50));
    }
  }

  // Jadikan bounce (maju-mundur)
  return makeBounceSequence(rawFrames);
}

/**
 * Render urutan frame Story Boomerang (tiap pose/slot dimainkan bergantian)
 */
export function generateStoryBoomerangFrames(
  bursts: string[][],
  fallbackPhotos: string[]
): string[] {
  const result: string[] = [];
  const count = Math.max(bursts.length, fallbackPhotos.length);

  for (let s = 0; s < count; s++) {
    const b = bursts[s];
    if (b && b.length > 1) {
      const bounced = makeBounceSequence(b);
      result.push(...bounced);
    } else if (fallbackPhotos[s]) {
      for (let i = 0; i < 4; i++) {
        result.push(fallbackPhotos[s]);
      }
    }
  }

  return result.length > 0 ? result : fallbackPhotos;
}

/**
 * Encode array of dataUrls / images ke file Animated GIF HD menggunakan gifenc + dithering
 */
export async function encodeGifFromFrames(
  frameUrls: string[],
  targetShortSide = 720,
  delayMs = 80,
  onProgress?: (percent: number) => void
): Promise<Blob> {
  if (frameUrls.length === 0) {
    throw new Error('Tidak ada frame untuk dibuat GIF');
  }

  // Hitung dimensi HD berbasis sisi pendek dengan batas piksel optimal (1.4MP)
  const firstImg = await loadImage(frameUrls[0]);
  const { width, height } = calcHdDimensions(
    firstImg.width,
    firstImg.height,
    targetShortSide,
    2160,
    1_400_000,
    false
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const gif = GIFEncoder();

  for (let i = 0; i < frameUrls.length; i++) {
    const img = i === 0 ? firstImg : await loadImage(frameUrls[i]);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const { data } = ctx.getImageData(0, 0, width, height);
    const palette = quantize(data, 256);
    const index = applyPaletteDithered(data, width, height, palette);

    gif.writeFrame(index, width, height, {
      palette,
      delay: delayMs,
    });

    if (onProgress) {
      onProgress(Math.round(((i + 1) / frameUrls.length) * 100));
    }

    // Beri nafas ke UI thread tiap beberapa frame agar progress bar tetap responsif
    if (i % 3 === 2) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  gif.finish();
  const bytes = gif.bytes();
  return new Blob([bytes], { type: 'image/gif' });
}

/**
 * Encode array of frames ke file Video HD (MP4 / WebM) menggunakan MediaRecorder
 */
export async function encodeVideoFromFrames(
  frameUrls: string[],
  targetShortSide = 1080,
  fps = 14,
  loops = 2,
  onProgress?: (percent: number) => void
): Promise<{ blob: Blob; ext: string }> {
  if (frameUrls.length === 0) {
    throw new Error('Tidak ada frame untuk dibuat video');
  }

  // Load all images first
  const images: HTMLImageElement[] = [];
  for (let i = 0; i < frameUrls.length; i++) {
    images.push(await loadImage(frameUrls[i]));
  }

  const firstImg = images[0];
  const { width, height } = calcHdDimensions(
    firstImg.width,
    firstImg.height,
    targetShortSide,
    2160,
    Infinity,
    true
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Tentukan MIME type yang didukung browser dengan prioritas kualitas tinggi
  let mimeType = 'video/webm;codecs=vp9';
  let ext = 'webm';
  if (typeof MediaRecorder !== 'undefined') {
    if (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1.42E01E')) {
      mimeType = 'video/mp4;codecs=avc1.42E01E';
      ext = 'mp4';
    } else if (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1')) {
      mimeType = 'video/mp4;codecs=avc1';
      ext = 'mp4';
    } else if (MediaRecorder.isTypeSupported('video/mp4')) {
      mimeType = 'video/mp4';
      ext = 'mp4';
    } else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9')) {
      mimeType = 'video/webm;codecs=vp9';
      ext = 'webm';
    } else if (MediaRecorder.isTypeSupported('video/webm')) {
      mimeType = 'video/webm';
      ext = 'webm';
    }
  }

  // Gambar frame pertama sebelum start agar encoder langsung mengunci frame HD
  ctx.drawImage(images[0], 0, 0, width, height);

  const stream = canvas.captureStream(fps);
  const videoTrack = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000 });
  const chunks: Blob[] = [];

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) {
      chunks.push(e.data);
    }
  };

  const recordingPromise = new Promise<{ blob: Blob; ext: string }>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      resolve({ blob, ext });
    };
  });

  recorder.start();

  const totalFrames = images.length * loops;
  const frameIntervalMs = 1000 / fps;
  let currentFrame = 0;

  for (let l = 0; l < loops; l++) {
    for (let i = 0; i < images.length; i++) {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(images[i], 0, 0, width, height);
      videoTrack?.requestFrame?.();
      currentFrame++;
      if (onProgress) {
        onProgress(Math.round((currentFrame / totalFrames) * 100));
      }
      await new Promise((r) => setTimeout(r, frameIntervalMs));
    }
  }

  // Tunggu sejenak sebelum stop agar frame terakhir tercapture
  await new Promise((r) => setTimeout(r, 200));
  recorder.stop();

  return recordingPromise;
}
