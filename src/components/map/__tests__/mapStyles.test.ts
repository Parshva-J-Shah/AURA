import { describe, expect, it } from 'vitest';
import { buildAuraMapStyle } from '../mapStyles';

describe('buildAuraMapStyle', () => {
  const origin = 'https://aura-mumbai.vercel.app';

  it('constructs valid offline PMTiles and online OpenFreeMap styles with matching local assets', () => {
    const offlineDark = buildAuraMapStyle({ theme: 'dark', tileMode: 'offline', origin });
    const onlineLight = buildAuraMapStyle({ theme: 'light', tileMode: 'online', origin });

    expect(offlineDark.sources.openmaptiles).toEqual({
      type: 'vector',
      url: `pmtiles://${origin}/map/mumbai.pmtiles`,
    });
    expect(onlineLight.sources.openmaptiles).toEqual({
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
    });
    expect(offlineDark.sprite).toBe(`${origin}/map/sprites/ofm`);
    expect(offlineDark.glyphs).toBe(`${origin}/map/glyphs/{fontstack}/{range}.pbf`);
    expect(onlineLight.sprite).toBe(`${origin}/map/sprites/ofm`);
    expect(onlineLight.glyphs).toBe(`${origin}/map/glyphs/{fontstack}/{range}.pbf`);
  });

  it('includes OpenMapTiles base layers and distinct dark/light theme paint settings', () => {
    const dark = buildAuraMapStyle({ theme: 'dark', tileMode: 'offline', origin });
    const light = buildAuraMapStyle({ theme: 'light', tileMode: 'offline', origin });

    const sourceLayers = new Set(
      dark.layers
        .map((layer) => ('source-layer' in layer ? layer['source-layer'] : undefined))
        .filter((name): name is string => typeof name === 'string'),
    );

    expect(sourceLayers).toEqual(
      new Set(['park', 'landuse', 'water', 'waterway', 'aeroway', 'transportation', 'building', 'transportation_name', 'place']),
    );

    const darkBg = dark.layers.find((layer) => layer.id === 'background');
    const lightBg = light.layers.find((layer) => layer.id === 'background');
    expect(darkBg && 'paint' in darkBg ? darkBg.paint : null).not.toEqual(
      lightBg && 'paint' in lightBg ? lightBg.paint : null,
    );
  });
});
