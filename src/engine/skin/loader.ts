import JSZip from 'jszip';
import { SkinJson, SkinPackage } from './types';
import { MAX_GROUP_CHILDREN, MAX_GROUP_DEPTH } from './group';

export const MAX_ZIP_BYTES = 32 * 1024 * 1024; // 32 MB (§2)
export const MAX_UNPACKED_BYTES = 128 * 1024 * 1024; // 128 MB (§2)
export const RECOMMENDED_ZIP_BYTES = 150 * 1024; // 150 KB (§2)
export const MAX_SUPPORTED_MIN_APP = 2; // Level 2 (§3)
export const ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

const SUPPORTED_LAYER_TYPES = new Set(['image', 'set', 'text', 'shape', 'texture', 'group']);
const IMAGE_EXTENSIONS = new Set(['.png', '.webp', '.jpg', '.jpeg']);

function hasTemplateExpr(raw: string): boolean {
  return raw.includes('{') && raw.includes('}');
}

function validateLayerList(
  layers: unknown[],
  warnings: string[],
  groupDepth = 0,
  prefix = ''
): void {
  layers.forEach((layer, idx) => {
    const label = `${prefix}#${idx}`;
    if (!layer || typeof layer !== 'object') {
      warnings.push(`Lớp ${label} không đúng định dạng đối tượng nên sẽ được bỏ qua.`);
      return;
    }
    const l = layer as Record<string, unknown>;
    if (l.type === 'frame') {
      warnings.push(`Lớp ${label} dùng loại "frame" chưa được vBook hiển thị nên sẽ được bỏ qua.`);
    } else if (typeof l.type !== 'string' || !SUPPORTED_LAYER_TYPES.has(l.type)) {
      warnings.push(
        `Lớp ${label} dùng loại "${String(l.type)}" chưa được hỗ trợ nên sẽ được bỏ qua.`
      );
    }
    if (
      l.type === 'image' &&
      typeof l.src === 'string' &&
      !hasTemplateExpr(l.src) &&
      !normalizeSafePath(l.src)
    ) {
      warnings.push(
        `Đường dẫn ảnh "${l.src}" ở lớp ${label} chưa đúng định dạng tương đối nên ảnh sẽ không hiển thị.`
      );
    }
    if (l.type === 'group') {
      const nextDepth = groupDepth + 1;
      if (nextDepth > MAX_GROUP_DEPTH) {
        warnings.push(
          `Nhóm lớp ${label} vượt quá giới hạn lồng nhau ${MAX_GROUP_DEPTH} cấp nên sẽ được bỏ qua.`
        );
      }
      if (Array.isArray(l.layers)) {
        if (l.layers.length > MAX_GROUP_CHILDREN) {
          warnings.push(
            `Nhóm lớp ${label} có ${l.layers.length} lớp con, vượt giới hạn ${MAX_GROUP_CHILDREN} lớp. Chỉ ${MAX_GROUP_CHILDREN} lớp đầu tiên được sử dụng.`
          );
        }
        if (nextDepth <= MAX_GROUP_DEPTH) {
          validateLayerList(l.layers, warnings, nextDepth, `${label} > `);
        }
      }
    }
  });
}

export type LoadResult =
  | { ok: true; pkg: SkinPackage; warnings: string[] }
  | { ok: false; errors: string[] };

/**
 * Validate a relative asset path inside the skin package (§2).
 * Rejects absolute paths, `..`, `:`.
 */
export function normalizeSafePath(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') || trimmed.includes(':') || trimmed.includes('\\')) return null;
  const segments = trimmed.split('/');
  if (segments.some((s) => s === '..' || s === '')) return null;
  const normalized = segments.filter((s) => s !== '.');
  if (normalized.length === 0) return null;
  return normalized.join('/');
}

function getExt(path: string): string {
  const idx = path.lastIndexOf('.');
  return idx === -1 ? '' : path.slice(idx).toLowerCase();
}

function getMimeType(ext: string): string {
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

function localizedNameLength(val: SkinJson['name']): number {
  if (!val) return 0;
  if (typeof val === 'string') return val.length;
  return Math.max(0, ...Object.values(val).map((s) => (typeof s === 'string' ? s.length : 0)));
}

export function validateSkinJson(
  raw: unknown
): { ok: true; skin: SkinJson; warnings: string[] } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      errors: ['Không thể đọc cấu trúc skin.json. Đảm bảo nội dung tệp là đối tượng JSON đúng chuẩn rồi thử lại.'],
    };
  }

  const obj = raw as Record<string, unknown>;

  if (obj.schema !== 1) {
    errors.push(
      `Phiên bản schema không được hỗ trợ (hiện tại: ${String(obj.schema)}). Đặt "schema": 1 trong skin.json rồi tải lại.`
    );
  }

  const minApp = obj.minApp === undefined ? 1 : obj.minApp;
  if (typeof minApp !== 'number' || !Number.isInteger(minApp) || minApp < 1) {
    errors.push(
      `Giá trị "minApp" (${String(obj.minApp)}) cần là số nguyên từ 1 trở lên. Cập nhật skin.json rồi thử lại.`
    );
  } else if (minApp > MAX_SUPPORTED_MIN_APP) {
    errors.push(
      `Skin này yêu cầu phiên bản ứng dụng mức ${minApp}, cao hơn mức ${MAX_SUPPORTED_MIN_APP} đang được hỗ trợ. Đặt "minApp" tối đa là ${MAX_SUPPORTED_MIN_APP} để xem trước.`
    );
  }

  if (typeof obj.id !== 'string' || !ID_REGEX.test(obj.id)) {
    errors.push(
      'Trường "id" cần dài 1–64 ký tự và chỉ gồm chữ cái không dấu, số, dấu gạch ngang (-) hoặc gạch dưới (_).'
    );
  }

  if (obj.name && typeof obj.name === 'object' && !Array.isArray(obj.name)) {
    const nameObj = obj.name as Record<string, unknown>;
    if (!nameObj.en || !nameObj.vi) {
      warnings.push(
        'Nên bổ sung cả tên tiếng Việt ("vi") và tiếng Anh ("en") trong trường "name" để hiển thị đầy đủ.'
      );
    }
  }
  if (localizedNameLength(obj.name as SkinJson['name']) > 20) {
    warnings.push(
      'Tên skin dài hơn 20 ký tự, có thể bị cắt ngắn trên màn hình nhỏ. Nên giữ tối đa 20 ký tự.'
    );
  }

  if (Array.isArray(obj.layers)) {
    validateLayerList(obj.layers, warnings, 0, '');
  }

  if (obj.imageSets && typeof obj.imageSets === 'object' && !Array.isArray(obj.imageSets)) {
    for (const [setName, def] of Object.entries(obj.imageSets as Record<string, unknown>)) {
      if (def && typeof def === 'object') {
        const d = def as Record<string, unknown>;
        if (typeof d.count === 'number' && d.count > 128) {
          warnings.push(
            `Bộ ảnh "${setName}" có ${d.count} ảnh, vượt giới hạn 128 ảnh. Chỉ 128 ảnh đầu tiên được sử dụng.`
          );
        }
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, skin: obj as unknown as SkinJson, warnings };
}

/**
 * Load a skin from an in-memory ArrayBuffer / File (`.zip` or `.json`).
 */
export async function loadSkinFile(file: File): Promise<LoadResult> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.json')) {
    if (file.size > MAX_UNPACKED_BYTES) {
      return {
        ok: false,
        errors: ['Tệp skin.json vượt quá giới hạn 128 MB. Giảm dung lượng tệp rồi thử lại.'],
      };
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = validateSkinJson(parsed);
      if (!res.ok) return res;
      return {
        ok: true,
        pkg: {
          skin: res.skin,
          assets: new Map(),
          previewUrl: null,
          zipSizeBytes: file.size,
          unpackedSizeBytes: file.size,
        },
        warnings: [
          ...res.warnings,
          'Đang xem trước từ tệp skin.json riêng lẻ. Nén kèm ảnh thành tệp .zip để hiển thị đầy đủ.',
        ],
      };
    } catch {
      return {
        ok: false,
        errors: ['Không thể đọc skin.json do lỗi cú pháp JSON. Kiểm tra lại tệp rồi thử lại.'],
      };
    }
  }

  if (!lower.endsWith('.zip')) {
    return {
      ok: false,
      errors: ['Định dạng tệp chưa được hỗ trợ. Chọn gói .zip hoặc tệp skin.json rồi thử lại.'],
    };
  }

  if (file.size > MAX_ZIP_BYTES) {
    return {
      ok: false,
      errors: [
        `Gói .zip (${(file.size / 1024 / 1024).toFixed(1)} MB) vượt quá giới hạn 32 MB. Nén bớt ảnh rồi thử lại.`,
      ],
    };
  }

  try {
    const buffer = await file.arrayBuffer();
    return loadSkinFromZipBuffer(buffer, file.size);
  } catch {
    return {
      ok: false,
      errors: ['Không thể đọc tệp .zip. Kiểm tra lại tệp trên thiết bị rồi thử lại.'],
    };
  }
}

export async function loadSkinFromZipBuffer(
  buffer: ArrayBuffer | Uint8Array,
  zipSizeBytes?: number
): Promise<LoadResult> {
  const rawLen = zipSizeBytes ?? (buffer instanceof ArrayBuffer ? buffer.byteLength : buffer.byteLength);
  if (rawLen > MAX_ZIP_BYTES) {
    return {
      ok: false,
      errors: ['Gói .zip vượt quá giới hạn 32 MB. Nén bớt ảnh rồi thử lại.'],
    };
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return {
      ok: false,
      errors: ['Không thể mở tệp .zip vì tệp không đúng định dạng hoặc bị lỗi. Nén lại gói skin rồi thử lại.'],
    };
  }

  // Collect non-directory entries
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  if (entries.length === 0) {
    return {
      ok: false,
      errors: ['Gói .zip không chứa tệp nào. Thêm skin.json vào gói rồi thử lại.'],
    };
  }

  // Pre-check declared uncompressed size from zip headers (zip-bomb guard)
  let declaredTotal = 0;
  for (const entry of entries) {
    const internal = entry as unknown as { _data?: { uncompressedSize?: number } };
    const uSize = internal._data?.uncompressedSize ?? 0;
    if (uSize > 0) declaredTotal += uSize;
    if (declaredTotal > MAX_UNPACKED_BYTES) {
      return {
        ok: false,
        errors: ['Dung lượng sau khi giải nén vượt quá giới hạn 128 MB. Giảm kích thước ảnh trong gói rồi thử lại.'],
      };
    }
  }

  // Determine root vs single-folder layout (§2)
  const paths = entries.map((e) => e.name.replace(/\\/g, '/'));
  const hasRootSkin = paths.includes('skin.json');
  let prefix = '';

  if (!hasRootSkin) {
    const topDirs = new Set(paths.map((p) => (p.includes('/') ? p.split('/')[0] : '')));
    if (topDirs.size === 1) {
      const onlyDir = Array.from(topDirs)[0];
      if (onlyDir && onlyDir !== '.' && onlyDir !== '..' && paths.includes(`${onlyDir}/skin.json`)) {
        prefix = `${onlyDir}/`;
      }
    }
  }

  const skinEntry = zip.file(`${prefix}skin.json`);
  if (!skinEntry) {
    return {
      ok: false,
      errors: [
        'Không tìm thấy tệp skin.json trong gói .zip. Đặt skin.json ở thư mục gốc (hoặc trong một thư mục con duy nhất) rồi tải lại.',
      ],
    };
  }

  let skinRaw: unknown;
  let actualUnpacked = 0;
  try {
    const skinBytes = await skinEntry.async('uint8array');
    actualUnpacked += skinBytes.byteLength;
    if (actualUnpacked > MAX_UNPACKED_BYTES) {
      return {
        ok: false,
        errors: ['Dung lượng sau khi giải nén vượt quá giới hạn 128 MB. Giảm kích thước ảnh trong gói rồi thử lại.'],
      };
    }
    const text = new TextDecoder('utf-8').decode(skinBytes);
    skinRaw = JSON.parse(text);
  } catch {
    return {
      ok: false,
      errors: ['Không thể đọc skin.json trong gói .zip do lỗi cú pháp JSON. Sửa tệp rồi đóng gói lại.'],
    };
  }

  const validation = validateSkinJson(skinRaw);
  if (!validation.ok) return validation;

  const warnings = [...validation.warnings];
  if (rawLen > RECOMMENDED_ZIP_BYTES) {
    warnings.push(
      `Gói skin nặng ${(rawLen / 1024).toFixed(0)} KB. Nên giữ dưới 150 KB để tải nhanh hơn trên điện thoại.`
    );
  }

  const assets = new Map<string, string>();
  for (const entry of entries) {
    const normEntry = entry.name.replace(/\\/g, '/');
    if (!normEntry.startsWith(prefix)) continue;
    const rel = normEntry.slice(prefix.length);
    if (rel === 'skin.json') continue;

    const safeRel = normalizeSafePath(rel);
    if (!safeRel) continue;

    const ext = getExt(safeRel);
    if (!IMAGE_EXTENSIONS.has(ext)) continue;

    const bytes = await entry.async('uint8array');
    actualUnpacked += bytes.byteLength;
    if (actualUnpacked > MAX_UNPACKED_BYTES) {
      // Cleanup already created URLs
      for (const u of assets.values()) URL.revokeObjectURL(u);
      return {
        ok: false,
        errors: ['Dung lượng sau khi giải nén vượt quá giới hạn 128 MB. Giảm kích thước ảnh trong gói rồi thử lại.'],
      };
    }

    const blob = new Blob([new Uint8Array(bytes)], { type: getMimeType(ext) });
    assets.set(safeRel, URL.createObjectURL(blob));
  }

  const previewPath = normalizeSafePath(validation.skin.preview);
  const previewUrl = previewPath ? assets.get(previewPath) ?? null : null;

  return {
    ok: true,
    pkg: {
      skin: validation.skin,
      assets,
      previewUrl,
      zipSizeBytes: rawLen,
      unpackedSizeBytes: actualUnpacked,
    },
    warnings,
  };
}

export function revokeSkinPackage(pkg: SkinPackage | null) {
  if (!pkg) return;
  for (const url of pkg.assets.values()) {
    URL.revokeObjectURL(url);
  }
}
