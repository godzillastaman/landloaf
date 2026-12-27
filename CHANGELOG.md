# Changelog

## 0.0.3

The default picture changes: the sides of the block, and the colour of flat water and its shore. Away from the water, the ground, its shading and its contour lines are drawn as before.

### Added

- `landloaf/route`: draw roads and paths on the terrain, coloured by height, in six styles. Each route can glow on its own, and routes that cross merge.
- `waterStyle: 'resin'`, and themes that colour the ground by height, including `hujiyama` and `himalaya`.
- `lines` for the shadows of open lines, and `heights` and `heightToY()` on the terrain.

### Changed

- The sides of the block are tinted glass that shows the far wall, with a thin bright line along the bottom and the corners. They were one solid colour.
- Flat water (a lake, or the sea) is painted on the ground, so land and water no longer flicker. With the same theme its colour is different from 0.0.2, it gets paler at a low angle, and the shore has a thin bright line.

### Fixed

- `setAppear`, `setFrameFade` and `update` no longer overwrite `object.visible`.

## 0.0.2

The default picture is the same as in 0.0.1.

### Added

- `sun` and `shade`: choose where the light comes from and how strong the shading is. The sides of the block follow the light.
- `upsample`: set the smoothing on its own.
- `receiveShadow`: your objects can cast shadows on the ground.
- `quality: 'high' | 'low'`.
- `bake()` accepts your own `ElevationSource` as `source`.

### Deprecated

- `light`: use `quality: 'low'`. It still works.
