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
  #include <fog_vertex>
}
`;

export const FRAGMENT = /* glsl */ `
// 0 = solid, 1 = pearl slope, 2 = curtain
uniform int uMode;
uniform float uSlope;
// where the start line is, so the rainbow of the pearl counts from it
uniform float uStart;
uniform float uDraw;
uniform float uLight;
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
    alpha = 0.85 * pow(clamp(vAcross, 0.0, 1.0), 1.6);
  }
  // a light that climbs from the lowest point to the highest
  if (uLight >= 0.0) {
    float d = (vRise - uLight) / 0.09;
    color += (vTint + vec3(0.08)) * exp(-d * d);
  }
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;
