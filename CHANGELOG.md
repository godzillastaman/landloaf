# Changelog

## Unreleased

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
