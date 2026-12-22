/**
 * GLSL for the terrain surface. Contour lines are drawn in the fragment shader from the
 * height of each pixel, so the lines stay the same width on screen at any angle or distance.
 * `fwidth` needs WebGL 2, which every current three.js renderer uses.
 */

export const VERTEX = /* glsl */ `
attribute float aH;
varying float vH;
varying vec3 vN;
void main() {
  vH = aH;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const FRAGMENT = /* glsl */ `
uniform sampler2D uAbove;
uniform sampler2D uBelow;
uniform float uMin;
uniform float uMax;
uniform float uLevel;
uniform float uBase;
uniform float uWaterOn;
uniform float uColor;
uniform float uLines;
uniform float uStep;
uniform float uMajorEvery;
uniform float uWidth;
uniform float uMajorWidth;
uniform float uLineOpacity;
uniform float uMajorOpacity;
uniform float uLineAuto;
uniform float uPR;
uniform float uShadeK;
uniform vec2 uShadeRange;
uniform vec3 uLightDir;
uniform vec3 uLineColor;
varying float vH;
varying vec3 vN;

// 1 on a line, 0 off it. q counts lines (height / spacing); w is half the line width in device pixels.
float lineMask(float q, float w) {
  float f = fwidth(q);
  float d = abs(fract(q - 0.5) - 0.5) / max(f, 1e-6);
  // fade the lines out where they would crowd together
  return (1.0 - smoothstep(w - 0.5, w + 0.5, d)) * (1.0 - smoothstep(0.3, 0.7, f));
}

void main() {
  float lam = dot(normalize(vN), uLightDir);
  float shade = clamp(1.0 + (lam - uLightDir.y) * uShadeK, uShadeRange.x, uShadeRange.y);

  bool under = uWaterOn > 0.5 && vH <= uLevel;
  vec3 c = vec3(0.62, 0.65, 0.68);
  if (uColor > 0.5) {
    if (under) {
      float t = (vH - uMin) / max(uLevel - uMin, 1e-6);
      c = texture2D(uBelow, vec2(clamp(t, 0.0, 1.0), 0.5)).rgb;
    } else {
      float t = (vH - uBase) / max(uMax - uBase, 1e-6);
      c = texture2D(uAbove, vec2(clamp(t, 0.0, 1.0), 0.5)).rgb;
    }
  }
  c *= shade;

  if (uLines > 0.5) {
    float q = vH / uStep;
    float minor = lineMask(q, uWidth * uPR * 0.5) * uLineOpacity;
    float major = lineMask(q / uMajorEvery, uMajorWidth * uPR * 0.5) * uMajorOpacity;
    float m = max(minor, major);
    vec3 lc = uLineAuto > 0.5 ? c * 0.3 : uLineColor;
    c = mix(c, lc, m * (under ? 0.5 : 1.0));
  }
  gl_FragColor = vec4(c, 1.0);
}
`;
