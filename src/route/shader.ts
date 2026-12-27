export const VERTEX = /* glsl */ `
attribute vec3 tint;
attribute float along;
attribute float across;
attribute float rise;
attribute vec2 sideDir;
varying vec3 vTint;
varying float vAlong;
varying float vAcross;
varying float vRise;
varying vec2 vSide;
varying vec3 vWorld;
varying float vViewZ;
varying vec2 vDepth;
#ifdef PIXELS
// a line of the same width on screen at any distance
attribute vec3 ahead;
uniform float uHalfPx;
uniform vec2 uViewport;
#endif
#include <fog_pars_vertex>
void main() {
  vTint = tint;
  vAlong = along;
  vAcross = across;
  vRise = rise;
  vSide = sideDir;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
#ifdef PIXELS
  vec4 next = projectionMatrix * modelViewMatrix * vec4(position + ahead * 0.05, 1.0);
  vec2 way = (next.xy / next.w - gl_Position.xy / gl_Position.w) * uViewport;
  vec2 across2 = length(way) > 0.0 ? normalize(vec2(-way.y, way.x)) : vec2(0.0, 1.0);
  gl_Position.xy += across2 * across * uHalfPx * 2.0 / uViewport * gl_Position.w;
#endif
  vViewZ = mvPosition.z;
  vDepth = vec2(projectionMatrix[2][2], projectionMatrix[3][2]);
  #include <fog_vertex>
}
`;

export const FRAGMENT = /* glsl */ `
// 0 = solid, 1 = pearl slope, 2 = curtain or wall of light, 3 = dashes
uniform int uMode;
uniform float uSlope;
// where the start line is, so the rainbow of the pearl counts from it
uniform float uStart;
// dashes along the whole route
uniform float uRepeat;
uniform float uDraw;
// how strong the light is; 1 is the usual
uniform float uStrength;
uniform float uLight;
// rounded highlight across a flat band
uniform float uGloss;
// above 0 on the face of a band: where routes meet, the pixel nearest to a centre line wins
uniform float uMerge;
uniform float uOrder;
// 1 flow, 2 comet, 3 pulse, 4 climb; drawing and the dot are done outside
uniform int uEffect;
uniform vec3 uEffectColor;
uniform float uTime;
uniform float uLoop;
uniform float uLit;
// the lowest height of this route, and its range
uniform vec2 uRise;
varying float vViewZ;
varying vec2 vDepth;
varying vec3 vTint;
varying float vAlong;
varying float vAcross;
varying float vRise;
varying vec2 vSide;
varying vec3 vWorld;
#include <fog_pars_fragment>
void main() {
  // only while drawing: at the seam, anti-aliasing can read a hair past 1
  if (uDraw < 1.0 && vAlong > uDraw) discard;
  if (uMode == 3 && fract(vAlong * uRepeat) > 0.6) discard;
  vec3 color = vTint;
  float alpha = 1.0;
  if (uMode == 1) {
    // black pearl: a dark body, a soft band of lustre, a sharp glint and a faint rainbow
    vec3 side = normalize(vec3(vSide.x, 0.0, vSide.y) + vec3(1e-5, 0.0, 0.0));
    vec3 N = normalize(vec3(0.0, 0.75, 0.0) + side * uSlope * 0.65);
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 L = normalize(vec3(-0.4, 0.82, -0.4));
    float nl = max(dot(N, L), 0.0);
    float rl = max(dot(reflect(-V, N), L), 0.0);
    float angle = max(dot(N, V), 0.0);
    float t = clamp(vAcross * 0.5 + 0.5, 0.0, 1.0);
    vec3 shift = 0.5 + 0.5 * cos(6.283 * (vec3(0.0, 0.33, 0.67) + angle * 1.1 + (vAlong - uStart) * 5.0 + t * 0.35));
    float lustre = exp(-pow(t - 0.34, 2.0) / 0.03) * (0.55 + 0.45 * nl);
    float spark = pow(rl, 34.0) + 0.35 * pow(1.0 - angle, 3.0);
    color = vTint + shift * (0.018 + 0.05 * lustre) + vec3(lustre * 0.13 + spark * 0.55);
  } else if (uMode == 2) {
    // a stronger light is brighter and reaches further
    alpha = min(1.0, 0.85 * uStrength) * pow(clamp(vAcross, 0.0, 1.0), 1.6 / max(uStrength, 0.01));
    if (uStrength <= 0.0) discard;
  }
  if (uGloss > 0.0) {
    // lit like a round bar: darker at both sides, a bright core and a thin highlight
    float a = clamp(vAcross, -1.0, 1.0);
    color *= mix(0.62, 1.08, sqrt(max(1.0 - a * a, 0.0)));
    color = mix(color, vec3(1.0), 0.28 * pow(1.0 - abs(a), 4.0));
    // the same on both sides, so two bands that cross read as one shape
    color += vec3(0.16) * exp(-pow(a / 0.17, 2.0));
  }
  // a light that climbs from the lowest point to the highest
  if (uLight >= 0.0) {
    float d = (vRise - uLight) / 0.09;
    color += (vTint + vec3(0.08)) * exp(-d * d);
  }
  float pass = 0.0;
  if (uEffect == 1) {
    pass = pow(0.5 + 0.5 * cos(6.2832 * (vAlong * max(1.0, floor(uRepeat / 4.0)) - uTime * 0.7)), 5.0);
  } else if (uEffect == 2) {
    const float TAIL = 0.22;
    float trip = uTime / 6.0;
    float behind = uLoop > 0.5 ? fract(trip - vAlong) : fract(trip / (1.0 + TAIL)) * (1.0 + TAIL) - vAlong;
    if (behind >= 0.0 && behind < TAIL) pass = pow(1.0 - behind / TAIL, 2.0);
  } else if (uEffect == 3) {
    pass = 0.3 - 0.3 * cos(3.1416 * uTime);
  } else if (uEffect == 4) {
    float at = fract(uTime / 3.0) * 1.4 - 0.2;
    float away = ((vRise - uRise.x) / uRise.y - at) / 0.1;
    pass = exp(-away * away);
  }
  pass *= uLit;
  color = mix(color, uEffectColor, 0.85 * pass);
  if (uMode == 2) alpha = min(1.0, alpha * (1.0 + pass));
  gl_FragDepth = gl_FragCoord.z;
  if (uMerge > 0.0) {
    // pull the face towards the camera, more near its centre: a union of the bands, over every edge
    float z = vViewZ + 0.8 + 1.4 * (1.0 - min(abs(vAcross), 1.0)) + 2.5 * uOrder;
    gl_FragDepth = (vDepth.x * z + vDepth.y) / -z * 0.5 + 0.5;
  }
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;
