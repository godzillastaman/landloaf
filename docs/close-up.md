# Is the terrain fine enough up close?

Yes, for an area of 2 to 3 km with a road on it. The built-in sources stay as they are.

![The same corner of Phillip Island, baked four ways](close-up.jpg)

All four are 2.5 km wide (Phillip Island, Australia), with the circuit drawn on them and heights exaggerated three times.

| Picture | Source | `--cells` | Seen up close |
| --- | --- | --- | --- |
| top left | Copernicus GLO-30 | 96 | smooth slopes, clean contour lines |
| top right | Copernicus GLO-30 | 512 | the same hills, contour lines a little ragged, 27 times the file size |
| bottom left | Terrain Tiles, zoom 14 | 512 | box-shaped marks in the contour lines |
| bottom right | Terrain Tiles, zoom 15 | 512 | steps of a metre all over |

- GLO-30 has a point about every 30 m. Over 2.5 km, 96 cells already hold all of it; more cells only make the file bigger. A good number is the width in metres divided by 30.
- landloaf reads Terrain Tiles down to zoom 12. Reading finer ones added steps here, not shape, so the limit stays.
- For real detail under 30 m, such as banks and kerbs, bring your own survey as an `ElevationSource` ([how](bake.md#your-own-source)).
- The Geospatial Information Authority of Japan has finer data. It is not built in, because it is not settled whether a baked file made from it may be passed on without an application.
