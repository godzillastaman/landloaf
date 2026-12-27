/**
 * GLSL for the terrain surface. Contour lines are drawn per pixel from the height, so they keep
 * the same width on screen at any angle or distance. `fwidth` needs WebGL 2.
 */

export const MAX_STOPS = 8;

export const VERTEX = /* glsl */ `
attribute float heightM;
attribute float wet;
varying float vWet;
attribute vec3 slope;
varying float vHeight;
varying vec3 vSlope;
varying vec2 vUv;
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vHeight = heightM;
  vWet = wet;
  vSlope = slope;
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

export const FRAGMENT = /* glsl */ `
#define PLAIN_WATER 0.4
#define MAX_STOPS ${MAX_STOPS}
uniform vec3 uAbove[MAX_STOPS];
uniform float uAboveAt[MAX_STOPS];
uniform vec3 uBelow[MAX_STOPS];
uniform float uBelowAt[MAX_STOPS];
uniform vec3 uGround;
uniform vec3 uLine;
uniform int uLineMode;
uniform float uTint;
uniform float uBase;
uniform float uDomain;
uniform float uLevel;
uniform float uWaterOn;
uniform float uLake;
varying float vWet;
uniform float uLines;
uniform float uStep;
uniform float uOffset;
uniform float uFloor;
uniform float uCeil;
uniform float uPixelRatio;
uniform float uLineWidth;
uniform float uMajorWidth;
uniform float uLineOpacity;
uniform float uMajorOpacity;
uniform float uMajorEvery;
uniform float uShadeMin;
uniform float uShadeMax;
uniform float uShadow;
uniform vec3 uLightDir;
uniform sampler2D uShadowMap;
uniform vec3 uBg;
uniform vec3 uWater;
uniform float uPlain;
varying vec3 vWorld;
uniform float uAppear;
uniform float uMinM;
uniform float uSpanM;
varying float vHeight;
varying vec3 vSlope;
varying vec2 vUv;
#include <fog_pars_fragment>

// Unused slots repeat the last stop, so the loop needs no count.
vec3 ramp(vec3 colors[MAX_STOPS], float at[MAX_STOPS], float t) {
  vec3 c = colors[0];
  for (int i = 1; i < MAX_STOPS; i++) {
    c = mix(c, colors[i], clamp((t - at[i - 1]) / max(at[i] - at[i - 1], 1e-6), 0.0, 1.0));
  }
  return c;
}

void main() {
  // flat water is painted on the surface itself, so land and water meet at exactly one height
  float shoreWidth = max(fwidth(vWet), 1e-4);
  float water = uWaterOn * uLake * smoothstep(0.5 - shoreWidth, 0.5 + shoreWidth, vWet);
  bool under = uWaterOn > 0.5 && (uLake > 0.5 ? vWet >= 0.5 : vHeight <= uLevel);
  float t = clamp((vHeight - uBase) / uDomain, 0.0, 1.0);
  vec3 tone = under
    ? ramp(uBelow, uBelowAt, clamp((vHeight - uMinM + 1e-3) / (max(uLevel - uMinM, 0.0) + 1e-3), 0.0, 1.0))
    : ramp(uAbove, uAboveAt, t);
  vec3 color = mix(uGround, tone, uTint);

  // One light, from the north-west unless the sun option says otherwise. Flat ground is 1, slopes facing the light are brighter.
  float lit = dot(normalize(vSlope), uLightDir);
  float shade = lit >= uLightDir.y
    ? mix(1.0, uShadeMax, (lit - uLightDir.y) / max(1.0 - uLightDir.y, 0.001))
    : mix(1.0, uShadeMin, (uLightDir.y - lit) / max(uLightDir.y, 0.001));
  color *= clamp(shade, uShadeMin, uShadeMax);
  // soft shadow under a line
  color *= 1.0 - uShadow * texture2D(uShadowMap, vUv).a;

  float f = (vHeight + uOffset) / uStep;
  float k = floor(f + 0.5);
  float major = step(abs(mod(k, uMajorEvery)), 0.5);
  float widthPx = mix(uLineWidth, uMajorWidth, major) * uPixelRatio;
  float distPx = abs(f - k) / max(fwidth(f), 1e-5);
  float line = 1.0 - smoothstep(widthPx * 0.5 - 0.5, widthPx * 0.5 + 0.5, distPx);
  // outside the chosen range only the heavy lines stay, so lines do not crowd
  float inside = step(uFloor, vHeight) * step(vHeight, uCeil);
  line *= max(inside, major) * uLines;
  // flat ground gets no line, or the whole face would fill
  line *= step(1e-5, fwidth(f));
  // lines appear from the lowest first
  float level = (vHeight - uMinM) / uSpanM;
  line *= clamp((uAppear * 1.15 - level) * 8.0, 0.0, 1.0);
  color = mix(uBg, color, clamp(uAppear * 1.6, 0.0, 1.0));
  vec3 lineColor = uLineMode == 0 ? uLine : uLineMode == 1 ? tone : color * 0.07;
  color = mix(color, lineColor, line * mix(uLineOpacity, uMajorOpacity, major) * (under ? 0.5 : 1.0) * (1.0 - water * (1.0 - uPlain)));
  if (water > 0.0 && uPlain < 0.5) {
    vec3 V = normalize(cameraPosition - vWorld);
    float edge = pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
    float glint = pow(max(dot(reflect(-V, vec3(0.0, 1.0, 0.0)), normalize(uLightDir)), 0.0), 24.0);
    vec3 sheet = mix(uWater, vec3(1.0), 0.45 * edge) + vec3(0.35 * glint);
    vec3 wet = mix(color, sheet, 0.42 + 0.3 * edge + 0.2 * glint);
    // a fine bright line along the shore
    float shore = 1.0 - smoothstep(0.5, 1.8, abs(vWet - 0.5) / shoreWidth);
    wet = mix(wet, vec3(1.0), 0.28 * shore);
    color = mix(color, wet, max(water, 0.28 * shore) * clamp(uAppear * 1.6, 0.0, 1.0));
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
  // one even tint, mixed on the final colours as a transparent sheet would be
  if (uPlain > 0.5)
    gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(uWater, 1.0)).rgb, PLAIN_WATER * water * clamp(uAppear * 1.6, 0.0, 1.0));
  #include <fog_fragment>
}
`;

export const WATER_VERTEX = /* glsl */ `
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

/** Clear when seen from above, brighter and denser at a low angle, with a soft glint. */
export const WATER_FRAGMENT = /* glsl */ `
#define PLAIN_WATER 0.4
uniform vec3 uColor;
uniform float uPlain;
uniform vec3 uLightDir;
varying vec3 vWorld;
#include <fog_pars_fragment>
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float facing = clamp(V.y, 0.0, 1.0);
  float edge = pow(1.0 - facing, 3.0);
  vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0));
  float glint = pow(max(dot(R, normalize(uLightDir)), 0.0), 24.0);
  vec3 color = mix(uColor, vec3(1.0), 0.45 * edge) + vec3(0.35 * glint);
  gl_FragColor = uPlain > 0.5 ? vec4(uColor, PLAIN_WATER) : vec4(color, 0.24 + 0.4 * edge + 0.2 * glint);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;
