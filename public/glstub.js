// Preview-only: a do-nothing WebGL2 so the game's menus can be looked at in a browser with no graphics chip.
(() => {
  if (!/glstub/.test(location.search + location.hash)) return;
  const orig = HTMLCanvasElement.prototype.getContext;
  const C = { VERSION: 0x1F02, SHADING_LANGUAGE_VERSION: 0x8B8C, VENDOR: 0x1F00, RENDERER: 0x1F01 };
  const nums = new Proxy({}, { get: () => 4096 });
  const ids = new Map();
  function make(canvas) {
    const tgt = function () {};
    const obj = {};
    const handler = {
      get(t, k) {
        if (k === 'canvas') return canvas;
        if (k === 'drawingBufferWidth') return canvas.width; if (k === 'drawingBufferHeight') return canvas.height;
        if (k === 'constructor') return { name: 'WebGL2RenderingContext' };
        if (typeof k === 'string' && /^[A-Z0-9_]+$/.test(k)) { if (!ids.has(k)) ids.set(k, 0x1000 + ids.size); return ids.get(k); }
        if (k === 'getParameter') return p => {
          if (p === ctx.VERSION) return 'WebGL 2.0'; if (p === ctx.SHADING_LANGUAGE_VERSION) return 'WebGL GLSL ES 3.00';
          if (p === ctx.VENDOR || p === ctx.RENDERER) return 'stub';
          if (p === ctx.VIEWPORT || p === ctx.SCISSOR_BOX) return new Int32Array([0, 0, canvas.width, canvas.height]);
          if (p === ctx.MAX_VIEWPORT_DIMS) return new Int32Array([8192, 8192]);
          if (p === ctx.ALIASED_LINE_WIDTH_RANGE || p === ctx.ALIASED_POINT_SIZE_RANGE) return new Float32Array([1, 1]);
          return 16;
        };
        if (k === 'getContextAttributes') return () => ({ alpha: true, antialias: true, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
        if (k === 'getExtension') return name => name === 'WEBGL_lose_context' ? { loseContext() {}, restoreContext() {} } : name === 'WEBGL_debug_renderer_info' ? null : {};
        if (k === 'getSupportedExtensions') return () => [];
        if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
        if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === ctx.ACTIVE_UNIFORMS || p === ctx.ACTIVE_ATTRIBUTES ? 0 : true);
        if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
        if (k === 'getUniformLocation') return () => ({});
        if (k === 'getAttribLocation') return () => 0;
        if (k === 'checkFramebufferStatus') return () => ctx.FRAMEBUFFER_COMPLETE;
        if (k === 'isContextLost') return () => false;
        if (k === 'getError') return () => 0;
        if (k === 'fenceSync') return () => ({});
        if (k === 'clientWaitSync') return () => ctx.ALREADY_SIGNALED;
        if (typeof k === 'string' && k.startsWith('create')) return () => ({});
        if (k === 'readPixels') return () => {};
        if (typeof k === 'symbol') return undefined;
        if (k in obj) return obj[k];
        return () => undefined;
      },
      set(t, k, v) { obj[k] = v; return true; },
    };
    const ctx = new Proxy(obj, handler);
    return ctx;
  }
  window.WebGL2RenderingContext ||= function () {};
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    if (type === 'webgl2' || type === 'webgl') { const real = null; return real || (this.__stub ||= make(this)); }
    return orig.call(this, type, attrs);
  };
})();
// preview: P releases the mouse (like Esc in a real browser) so the pause menu can be seen
if (/glstub/.test(location.search + location.hash)) addEventListener('keydown', e => { if (e.code === 'KeyP' && e.shiftKey) document.exitPointerLock?.(); }, true);
