/**
 * 浏览器端图片预处理。
 * 上传发往后端之前，用 Canvas 把长边等比压到 1440px 以内（JPEG 质量 0.82）：
 * 多图上传的带宽与模型 Token 都大幅下降，同时保证截图里的数字清晰可读。
 * 规则：
 *   - 长边不超过 1440px 且体积不大的 JPG / PNG 原样保留（截图不二次有损压缩）；
 *   - WEBP、超大图一律转 JPEG（智谱接口只收 JPG / PNG，且单张不超过 5M）。
 */

export const MAX_EDGE = 1440;
export const JPEG_QUALITY = 0.82;
/** 原样保留的体积上限 */
const KEEP_BYTES = 600 * 1024;
const THUMB_EDGE = 320;

export const ACCEPT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ACCEPT_ATTR = 'image/jpeg,image/png,image/webp';

export interface PreparedImage {
  id: string;
  name: string;
  /** 发送给后端的图片（data URL） */
  dataUrl: string;
  /** 抽屉与缩略图墙用的小图 */
  thumb: string;
  width: number;
  height: number;
  origWidth: number;
  origHeight: number;
  origBytes: number;
  outBytes: number;
}

export class ImageError extends Error {}

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new ImageError('这张图片无法解码，请换一张试试'));
    img.src = src;
  });

const readAsDataURL = (file: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new ImageError('读取图片失败'));
    reader.readAsDataURL(file);
  });

function rasterize(img: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImageError('当前浏览器不支持 Canvas');
  ctx.fillStyle = '#FFFFFF'; // 透明底转 JPEG 时垫白，避免发黑
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

/** 换算 data URL 的字节数 */
export const dataUrlBytes = (dataUrl: string) => {
  const i = dataUrl.indexOf(',');
  const payload = i >= 0 ? dataUrl.slice(i + 1) : dataUrl;
  return Math.floor((payload.length * 3) / 4) - (payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0);
};

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') && (ACCEPT_TYPES.includes(file.type) || file.type === '');
}

/** 压缩单张图片；失败时抛出带可读文案的 ImageError */
export async function prepareImage(file: File, id: string): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) throw new ImageError('只支持 JPG、PNG、WEBP 图片');
  if (file.type && !ACCEPT_TYPES.includes(file.type)) {
    throw new ImageError(`暂不支持 ${file.type.replace('image/', '').toUpperCase()} 格式，请先截图或另存为 JPG / PNG`);
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const origWidth = img.naturalWidth;
    const origHeight = img.naturalHeight;
    if (!origWidth || !origHeight) throw new ImageError('无法读取图片尺寸');
    const scale = Math.min(1, MAX_EDGE / Math.max(origWidth, origHeight));
    const width = Math.max(1, Math.round(origWidth * scale));
    const height = Math.max(1, Math.round(origHeight * scale));

    const lossless =
      scale === 1 && file.size <= KEEP_BYTES && (file.type === 'image/jpeg' || file.type === 'image/png');
    const dataUrl = lossless
      ? await readAsDataURL(file)
      : rasterize(img, width, height).toDataURL('image/jpeg', JPEG_QUALITY);

    const tScale = Math.min(1, THUMB_EDGE / Math.max(origWidth, origHeight));
    const thumb = rasterize(img, Math.max(1, Math.round(origWidth * tScale)), Math.max(1, Math.round(origHeight * tScale))).toDataURL(
      'image/jpeg',
      0.72,
    );

    return {
      id,
      name: file.name || `截图 ${id.slice(-4)}`,
      dataUrl,
      thumb,
      width,
      height,
      origWidth,
      origHeight,
      origBytes: file.size,
      outBytes: dataUrlBytes(dataUrl),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 并发压缩（限流，避免一次性解码二十张大图卡死页面） */
export async function prepareImages(files: File[], limit = 3): Promise<{ ok: PreparedImage[]; failed: { name: string; reason: string }[] }> {
  const ok: PreparedImage[] = [];
  const failed: { name: string; reason: string }[] = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < files.length) {
      const file = files[cursor];
      const id = `up${Date.now().toString(36)}${cursor.toString(36)}`;
      cursor++;
      try {
        ok.push(await prepareImage(file, id));
      } catch (e) {
        failed.push({ name: file.name || '图片', reason: e instanceof Error ? e.message : '处理失败' });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, files.length) }, worker));
  return { ok, failed };
}

export const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);
