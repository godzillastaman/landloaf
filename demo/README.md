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

The roads and the circuit are from OpenStreetMap (© OpenStreetMap contributors, ODbL):

    landloaf route --way 43598473 --direction counterclockwise --out phillip-island-circuit.geojson
    landloaf route --way 421576631,421576630,67200606,723298889 --out naganuma-road-1.geojson
    landloaf route --way 104675795,614591763,614591764,1131096649,1131096650,1131096672,1131096671 --out naganuma-road-36.geojson
    landloaf route --way 104514610,614828972 --out naganuma-road-198.geojson
