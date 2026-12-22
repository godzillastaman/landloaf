# Demo

`npm run demo` builds `dist/index.html`, one file with the viewer, three.js and six baked places.

The six files in `data/` were made with the CLI:

    landloaf --center=-38.5040,145.2320 --size 3km --cells 96 --water sea --geology --name phillip-island
    landloaf --center 38.6974,141.1351 --size 7km   --cells 192 --name naganuma
    landloaf --center 35.3606,138.7274 --size 40km  --cells 128 --name fuji
    landloaf --center 36.10,-112.10    --size 45km  --cells 128 --name grand-canyon
    landloaf --center 27.9881,86.9250  --size 40km  --cells 128 --name everest
    landloaf --bounds 9,138,26,152     --cells 128 --name mariana

`geology` was then added to the other five with `fetchGeology(bounds, createHttp())`.
