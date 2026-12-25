/** Plain numbers for the sides of the water. No three.js, so it is easy to test. */
export interface Walls {
  /** Two points for each point of the edge: on the ground, then at the water line. */
  positions: Float32Array;
  /** Triangles for the stretches of the edge that are under water. */
  indices: number[];
  /** Line segments along the top of those stretches. */
  rim: Float32Array;
  /** For each point of the edge, 0 at the water line to 1 at the deepest. */
  depths: number[];
}

export function waterWalls(surface: Float32Array, edge: readonly number[], waterY: number): Walls {
  const positions = new Float32Array(edge.length * 6);
  const under = edge.map((v) => Math.max(0, waterY - surface[v * 3 + 1]));
  const deepest = under.reduce((a, b) => Math.max(a, b), 0);
  edge.forEach((v, j) => {
    const [x, y, z] = [surface[v * 3], surface[v * 3 + 1], surface[v * 3 + 2]];
    positions.set([x, Math.min(y, waterY), z, x, waterY, z], j * 6);
  });
  const indices: number[] = [];
  const rim: number[] = [];
  // a little less than this is the water lying on flat ground, which has no side to show
  const shallow = 0.1;
  for (let j = 0; j + 1 < edge.length; j++) {
    if (under[j] <= shallow && under[j + 1] <= shallow) continue;
    const a = j * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    rim.push(...positions.subarray(a * 3 + 3, a * 3 + 6), ...positions.subarray(a * 3 + 9, a * 3 + 12));
  }
  return { positions, indices, rim: Float32Array.from(rim), depths: under.map((d) => (deepest > 0 ? d / deepest : 0)) };
}
