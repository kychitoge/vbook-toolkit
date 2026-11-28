import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import {
  loadSkinFromZipBuffer,
  normalizeSafePath,
  validateSkinJson,
  MAX_ZIP_BYTES,
} from '../loader';

describe('skin loader & validator (§2, §3)', () => {
  it('rejects unsafe paths', () => {
    expect(normalizeSafePath('images/bg.png')).toBe('images/bg.png');
    expect(normalizeSafePath('../secret.png')).toBeNull();
    expect(normalizeSafePath('/abs/path.png')).toBeNull();
    expect(normalizeSafePath('C:/win/path.png')).toBeNull();
    expect(normalizeSafePath('')).toBeNull();
  });

  it('validates schema, minApp (<= 2) and id regex', () => {
    expect(validateSkinJson({ schema: 1, minApp: 1, id: 'my_skin-01' }).ok).toBe(true);
    expect(validateSkinJson({ schema: 1, minApp: 2, id: 'lvl2_skin' }).ok).toBe(true);
    expect(validateSkinJson({ schema: 2, minApp: 1, id: 'ok' }).ok).toBe(false);
    expect(validateSkinJson({ schema: 1, minApp: 3, id: 'ok' }).ok).toBe(false);
    expect(validateSkinJson({ schema: 1, minApp: 1, id: 'bad id!' }).ok).toBe(false);
  });

  it('validates group layers recursively and allows template image.src without warning', () => {
    const res = validateSkinJson({
      schema: 1,
      minApp: 2,
      id: 'group_skin',
      layers: [
        {
          type: 'group',
          repeat: 3,
          layers: [
            { type: 'image', src: "realm/{i == 0 ? 'a' : 'b'}.png" },
            { type: 'shape', fill: 'gold' },
          ],
        },
      ],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings).toHaveLength(0);
    }

    const deep = validateSkinJson({
      schema: 1,
      minApp: 2,
      id: 'deep_skin',
      layers: [
        {
          type: 'group',
          layers: [
            {
              type: 'group',
              layers: [
                {
                  type: 'group',
                  layers: [
                    {
                      type: 'group',
                      layers: [{ type: 'group', layers: [] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(deep.ok).toBe(true);
    if (deep.ok) {
      expect(deep.warnings.some((w) => w.includes('4'))).toBe(true);
    }
  });

  it('loads zip at root and inside single folder, rejects missing skin.json', async () => {
    const zipRoot = new JSZip();
    zipRoot.file('skin.json', JSON.stringify({ schema: 1, minApp: 1, id: 'root_skin' }));
    const bufRoot = await zipRoot.generateAsync({ type: 'uint8array' });
    const resRoot = await loadSkinFromZipBuffer(bufRoot);
    expect(resRoot.ok).toBe(true);
    if (resRoot.ok) expect(resRoot.pkg.skin.id).toBe('root_skin');

    const zipNested = new JSZip();
    zipNested.file('my_skin/skin.json', JSON.stringify({ schema: 1, minApp: 1, id: 'nested_skin' }));
    const bufNested = await zipNested.generateAsync({ type: 'uint8array' });
    const resNested = await loadSkinFromZipBuffer(bufNested);
    expect(resNested.ok).toBe(true);
    if (resNested.ok) expect(resNested.pkg.skin.id).toBe('nested_skin');

    const zipTwoDirs = new JSZip();
    zipTwoDirs.file('a/skin.json', JSON.stringify({ schema: 1, minApp: 1, id: 'a' }));
    zipTwoDirs.file('b/other.txt', 'hi');
    const bufTwo = await zipTwoDirs.generateAsync({ type: 'uint8array' });
    const resTwo = await loadSkinFromZipBuffer(bufTwo);
    expect(resTwo.ok).toBe(false);
  });

  it('rejects oversized zip declaration', async () => {
    const res = await loadSkinFromZipBuffer(new Uint8Array(10), MAX_ZIP_BYTES + 1);
    expect(res.ok).toBe(false);
  });
});
