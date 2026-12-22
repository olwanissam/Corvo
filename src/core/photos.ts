import type { Photo } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the gallery, and the making of a photo small before
 * it is sent. The server owns the list; this mirrors it and refreshes when
 * it changes.
 *
 * A photo from a phone is several megabytes and several thousand pixels
 * across. What is kept is a copy no more than FULL_SIDE pixels on its longer
 * side, which fills a screen and weighs a twentieth as much, and a thumbnail
 * for the grid. Both are made here, on the user's device, so the original is
 * never uploaded at all. Redrawing the picture also drops what the camera
 * wrote into the file, such as where it was taken.
 */

/** The longer side of the kept copy and of its thumbnail, in pixels. */
export const FULL_SIDE = 1600;
export const THUMB_SIDE = 480;
/** What the server takes for one photo: see MAX_IMAGE_BYTES there. A copy that comes out heavier is made again, coarser. */
const MOST_BYTES = 1_400_000;
export const MAX_CAPTION = 4000;

let list: Photo[] = [];
const listeners = new Set<() => void>();

function commit(next: Photo[]) {
  list = next;
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/photos');
    if (response.ok) commit((await response.json()) as Photo[]);
  } catch (error) {
    console.error(error);
  }
}

void refresh();
serverEvents.addEventListener('photos', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

/** The picture in a file, the right way up, or null when the browser cannot read it as one. */
async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void } | null> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    /* Some browsers decode kinds of picture in an <img> that they will not decode here. */
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image.naturalWidth > 0 ? { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => {} } : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawn(from: { source: CanvasImageSource; width: number; height: number }, most: number) {
  const scale = Math.min(1, most / Math.max(from.width, from.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(from.width * scale));
  canvas.height = Math.max(1, Math.round(from.height * scale));
  const pen = canvas.getContext('2d')!;
  /* Behind a picture with see-through parts, which a JPEG cannot keep. */
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(from.source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const encoded = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

async function base64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

/**
 * A photo made small: the copy to keep and its thumbnail, both of one kind.
 * WebP where the browser can write it, which is smaller for the same
 * picture; JPEG where it cannot. Null when the file is not a picture the
 * browser can read.
 */
export async function shrink(file: Blob): Promise<{ image: Blob; thumb: Blob; width: number; height: number } | null> {
  const picture = await decode(file);
  if (!picture) return null;
  try {
    const full = drawn(picture, FULL_SIDE);
    const small = drawn(picture, THUMB_SIDE);
    /* A browser that cannot write WebP hands back a PNG instead of saying so. */
    const type = (await encoded(small, 'image/webp', 0.7))?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    let image: Blob | null = null;
    for (const quality of [0.8, 0.65, 0.5, 0.35]) {
      image = await encoded(full, type, quality);
      if (image && image.size <= MOST_BYTES) break;
    }
    const thumb = await encoded(small, type, 0.7);
    if (!image || !thumb || image.type !== type || thumb.type !== type) return null;
    return { image, thumb, width: full.width, height: full.height };
  } finally {
    picture.close();
  }
}

const problemIn = async (response: Response, otherwise: string) => ((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? otherwise;

export const photos = {
  /** The newest first. */
  getAll: () => list,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Make a photo small and post it with what was written about it. Resolves to what went wrong, or to nothing when it is in the gallery. */
  async post(file: Blob, caption: string): Promise<string | null> {
    const made = await shrink(file).catch(() => null);
    if (!made) return 'That file could not be read as a photo.';
    try {
      const response = await fetch('/api/photos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: await base64(made.image), thumb: await base64(made.thumb), caption, width: made.width, height: made.height }),
      });
      if (!response.ok) return problemIn(response, 'It could not be posted.');
      await refresh();
      return null;
    } catch {
      return 'The server could not be reached, so it was not posted.';
    }
  },

  /** Keep a change to what is written about a photo. Resolves to what went wrong, or to nothing. */
  async save(id: string, caption: string): Promise<string | null> {
    try {
      const response = await fetch(`/api/photos/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ caption }) });
      if (!response.ok) return problemIn(response, 'It could not be saved.');
      await refresh();
      return null;
    } catch {
      return 'The server could not be reached, so it was not saved.';
    }
  },

  /** Remove a photo for good. */
  remove(id: string) {
    commit(list.filter((photo) => photo.id !== id));
    fetch(`/api/photos/${id}`, { method: 'DELETE' }).then(refresh, refresh);
  },
};
