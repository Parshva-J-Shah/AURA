import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Compression, PMTiles, TileType, type Source } from 'pmtiles';
import { describe, expect, it } from 'vitest';
import { buildAuraMapStyle } from '../src/components/map/mapStyles';

function createBufferSource(buf: Buffer, key: string): Source {
  return {
    getKey: () => key,
    async getBytes(offset: number, length: number) {
      const slice = buf.subarray(offset, offset + length);
      const ab = slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
      return { data: ab };
    },
  };
}

async function nodeDecompress(buf: ArrayBuffer, compression: Compression): Promise<ArrayBuffer> {
  if (compression === Compression.None || compression === Compression.Unknown) {
    return buf;
  }
  if (compression === Compression.Gzip) {
    const out = gunzipSync(Buffer.from(buf));
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  }
  throw new Error(`Unsupported compression in test: ${compression}`);
}

describe('AURA Mumbai PMTiles archive and PWA Workbox configuration', () => {
  const rootDir = process.cwd();
  const pmtilesPath = path.join(rootDir, 'public', 'map', 'mumbai.pmtiles');

  it('has valid Mumbai PMTiles metadata covering all style source-layers and central Mumbai tiles', async () => {
    const archiveBuf = fs.readFileSync(pmtilesPath);
    const pmtiles = new PMTiles(createBufferSource(archiveBuf, pmtilesPath), undefined, nodeDecompress);

    const header = await pmtiles.getHeader();
    expect(header.specVersion).toBe(3);
    expect(header.tileType).toBe(TileType.Mvt);
    expect(header.minZoom).toBeLessThanOrEqual(12);
    expect(header.maxZoom).toBeGreaterThanOrEqual(14);
    expect(header.minLon).toBeLessThanOrEqual(72.866);
    expect(header.maxLon).toBeGreaterThanOrEqual(72.866);
    expect(header.minLat).toBeLessThanOrEqual(19.04);
    expect(header.maxLat).toBeGreaterThanOrEqual(19.04);

    const meta = (await pmtiles.getMetadata()) as { vector_layers?: Array<{ id: string }> };
    const archiveLayerIds = new Set((meta.vector_layers ?? []).map((layer) => layer.id));

    const style = buildAuraMapStyle({
      theme: 'dark',
      tileMode: 'offline',
      origin: 'https://aura-mumbai.vercel.app',
    });
    const styleSourceLayers = style.layers
      .map((layer) => ('source-layer' in layer ? layer['source-layer'] : undefined))
      .filter((name): name is string => typeof name === 'string');

    expect(styleSourceLayers.length).toBeGreaterThan(0);
    for (const sourceLayer of styleSourceLayers) {
      expect(archiveLayerIds.has(sourceLayer)).toBe(true);
    }

    const centralTile = await pmtiles.getZxy(12, 2877, 1827);
    expect(centralTile).toBeDefined();
    expect(centralTile!.data.byteLength).toBeGreaterThan(10_000);
  });

  it('excludes .pmtiles from Workbox precache globPatterns and enables rangeRequests for PMTiles', () => {
    const viteConfig = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
    const globMatch = viteConfig.match(/globPatterns:\s*\[([^\]]+)\]/);
    expect(globMatch).not.toBeNull();
    expect(globMatch![1]).not.toContain('pmtiles');
    expect(viteConfig).toContain('rangeRequests: true');
  });
});
