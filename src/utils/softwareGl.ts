/** True when WebGL is drawn by the CPU (SwiftShader, llvmpipe, ...): no multisampling there, it costs too much. */
let cached: boolean | null = null;
export function detectSoftwareGl(): boolean {
  if (cached !== null) return cached;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return (cached = true);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return (cached = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu));
  } catch {
    return false;
  }
}
