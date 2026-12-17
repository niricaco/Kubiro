import * as THREE from 'three';

/** Which two world axes the grid lines run along: 'xz' = floor plan, 'xy' = elevation seen from the front, 'zy' = from the side. */
export type GridPlane = 'xz' | 'xy' | 'zy';

/**
 * The adaptive grid shader: line levels at 10x steps (cell = 10^n m), each faded by its on-screen spacing, so detail
 * appears while zooming in and coarser levels take over when zooming out. Shared by the main view and the split views.
 */
export function makeGridMaterial(plane: GridPlane): THREE.ShaderMaterial {
  const swizzle = plane === 'xz' ? 'w.xz' : plane === 'xy' ? 'w.xy' : 'w.zy';
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: plane === 'xz' ? THREE.FrontSide : THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xffffff) },
      uOpacity: { value: 0.45 },
      uLevel: { value: 1 },
      uCam: { value: new THREE.Vector2() },
      uFade: { value: 1000 },
    },
    vertexShader: `
        varying vec2 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = ${swizzle};
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
    fragmentShader: `
        varying vec2 vWorld;
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uLevel;
        uniform vec2 uCam;
        uniform float uFade;
        float level(vec2 p, float s) {
          vec2 c = p / s;
          vec2 w = max(fwidth(c), vec2(1e-6));
          vec2 g = abs(fract(c - 0.5) - 0.5) / w;
          float line = 1.0 - min(min(g.x, g.y), 1.0);
          // lines closer together than ~8 px vanish, fully drawn from ~20 px spacing (fine levels stay quiet while zooming in)
          float density = 1.0 - smoothstep(0.05, 0.125, max(w.x, w.y));
          return line * density;
        }
        void main() {
          float base = floor(uLevel) - 2.0;
          float a = 0.0;
          for (int i = 0; i < 6; i++) {
            float s = pow(10.0, base + float(i));
            a = max(a, level(vWorld, s) * (0.22 + 0.14 * float(i)));
          }
          float d = length(vWorld - uCam);
          a *= 1.0 - smoothstep(uFade * 0.3, uFade, d);
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a * uOpacity * 2.0);
        }`,
  });
}
