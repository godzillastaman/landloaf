# Marks

`landloaf/marks` puts dots, numbers and bubbles on the terrain. They stay at their place when the view turns.

```ts
import { addMarks } from 'landloaf/marks';

const marks = addMarks(viewer, [
  { lat: 38.6974, lon: 141.1351, text: 'Naganuma' },
  { route, at: 0.25, kind: 'number', text: 1 },
  { route, at: 'highest', text: 'Highest' },
  { route, at: 'lowest', kind: 'dot' },
]);
marks.dispose();
```

The words are HTML. Restyle them with `.landloaf-dot`, `.landloaf-number`, `.landloaf-bubble` or your own `className`, or pass an `element`. With your own scene, pass `{ terrain, renderer, scene, camera }` instead of the viewer; the canvas must be in the page. Marks are drawn over the hills.
