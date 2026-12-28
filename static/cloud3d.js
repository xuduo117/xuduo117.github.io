// Rotatable volume rendering of a density cube.
// The data file sets window.CLOUD3D; each volume is a base64 PNG atlas of depth slices, 8 bits per cell.
(() => {
const VS = `#version 300 es
in vec2 p; out vec2 ndc; void main(){ ndc = p; gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 ndc; out vec4 frag;
uniform sampler3D vol; uniform sampler2D cmap;
uniform vec3 eye, right, up, fwd, bmin, bmax; uniform vec2 fov;
uniform float lo, hi, kappa, dstep;
const vec3 BG = vec3(6.0, 8.0, 12.0) / 255.0;
void main(){
  vec3 rd = normalize(fwd + right * ndc.x * fov.x + up * ndc.y * fov.y), iv = 1.0 / rd;
  vec3 t0 = (bmin - eye) * iv, t1 = (bmax - eye) * iv, a = min(t0, t1), b = max(t0, t1);
  float tn = max(max(max(a.x, a.y), a.z), 0.0), tf = min(min(b.x, b.y), b.z);
  vec3 acc = vec3(0.0); float al = 0.0;
  float t = tn + fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * dstep;
  for (int i = 0; i < 700; i++) {
    if (t > tf || al > 0.985) break;
    float v = texture(vol, (eye + rd * t - bmin) / (bmax - bmin)).r;
    if (v > lo) {
      float s = clamp((v - lo) / (hi - lo), 0.0, 1.0);
      float o = 1.0 - exp(-kappa * pow(s, 1.5) * dstep);
      acc += (1.0 - al) * o * texture(cmap, vec2(s, 0.5)).rgb; al += (1.0 - al) * o;
    }
    t += dstep;
  }
  frag = vec4(acc + (1.0 - al) * BG, 1.0);
}`;
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a, b) => [a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]];
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

document.querySelectorAll('.cloud').forEach(root => {
  const stage = root.querySelector('.stage'), glCanvas = root.querySelector('.gl'), lines = root.querySelector('.lines');
  const msg = root.querySelector('.msg'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let D, gl, U, box, visible = false, started = false, dirty = true, spin = !still, last = 0;
  let az = 0.55, el = 0.32, zoom = 1, fromSun = false;
  const textures = {};
  let queued = false;
  const wake = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };

  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !started) { started = true; load(); }
    if (visible) wake();
  }, { rootMargin: '200px' }).observe(stage);

  function load() {
    const s = document.createElement('script');
    s.src = root.dataset.src;
    s.onload = () => start().catch(e => fail('The 3D view could not start in this browser.', e));
    s.onerror = () => fail('The 3D data could not be loaded. Reload the page to try again.');
    document.head.append(s);
  }
  function fail(text, err) { msg.textContent = text; msg.hidden = false; if (err) console.error(err); }

  async function start() {
    D = window.CLOUD3D;
    gl = glCanvas.getContext('webgl2', { antialias: false });
    if (!gl) return fail('This 3D view needs WebGL 2, which this browser does not provide.');
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    U = n => gl.getUniformLocation(prog, n);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const half = D.spacing / 2, min = D.origin.map(v => v - half), max = min.map((v, i) => v + D.dims[i] * D.spacing);
    box = { min, max, center: min.map((v, i) => (v + max[i]) / 2), diag: Math.hypot(...sub(max, min)) };
    const level = v => (1 + 254 * (v - D.vmin) / (D.vmax - D.vmin)) / 255;
    gl.uniform3fv(U('bmin'), min); gl.uniform3fv(U('bmax'), max);
    gl.uniform1f(U('lo'), level(D.window[0])); gl.uniform1f(U('hi'), level(D.window[1]));
    gl.uniform1f(U('kappa'), D.opacity * 60 / box.diag); gl.uniform1f(U('dstep'), D.spacing * 0.6);
    gl.uniform1i(U('vol'), 0); gl.uniform1i(U('cmap'), 1);

    const rgb = bytes(D.cmap), c = new Uint8Array(1024).fill(255);
    for (let i = 0; i < 256; i++) c.set(rgb.subarray(3 * i, 3 * i + 3), 4 * i);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, c);
    for (const k of ['MIN_FILTER', 'MAG_FILTER']) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], gl.LINEAR);
    for (const k of ['WRAP_S', 'WRAP_T']) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], gl.CLAMP_TO_EDGE);
    const stops = [0, 51, 102, 153, 204, 255].map(i => `rgb(${c[4*i]},${c[4*i+1]},${c[4*i+2]})`);
    root.querySelector('.scale i').style.background = `linear-gradient(90deg, ${stops})`;
    root.querySelector('.lo').textContent = Math.round(10 ** D.window[0]);
    root.querySelector('.hi').innerHTML = Math.round(10 ** D.window[1] / 10) * 10 + ' H<sub>2</sub> per cm³';

    await pick('sample');
    bind(); wake();
  }

  async function pick(name) {
    if (!textures[name]) {
      const bmp = await createImageBitmap(new Blob([bytes(D.volumes[name])], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
      const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      const px = g.getImageData(0, 0, bmp.width, bmp.height).data, [nx, ny, nz] = D.dims, out = new Uint8Array(nx * ny * nz);
      for (let k = 0, o = 0; k < nz; k++) for (let y = 0; y < ny; y++) {
        let i = ((Math.floor(k / D.cols) * ny + y) * bmp.width + (k % D.cols) * nx) * 4;
        for (let x = 0; x < nx; x++, i += 4) out[o++] = px[i];
      }
      textures[name] = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, textures[name]); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, nx, ny, nz, 0, gl.RED, gl.UNSIGNED_BYTE, out);
      for (const k of ['MIN_FILTER', 'MAG_FILTER']) gl.texParameteri(gl.TEXTURE_3D, gl['TEXTURE_' + k], gl.LINEAR);
      for (const k of ['WRAP_S', 'WRAP_T', 'WRAP_R']) gl.texParameteri(gl.TEXTURE_3D, gl['TEXTURE_' + k], gl.CLAMP_TO_EDGE);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, textures[name]);
    msg.hidden = true; dirty = true;
    root.querySelectorAll('[data-volume]').forEach(b => b.setAttribute('aria-pressed', b.dataset.volume === name));
  }

  function camera(aspect) {
    const c = box.center; let eye, tan;
    if (fromSun) {
      eye = D.sun; const w = unit(sub(c, eye)); let most = 0;
      for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) {
        const v = unit(sub([x ? box.max[0] : box.min[0], y ? box.max[1] : box.min[1], z ? box.max[2] : box.min[2]], eye));
        most = Math.max(most, Math.acos(Math.min(1, dot(v, w))));
      }
      tan = Math.tan(most) * 0.5 / zoom;  // the sky footprint fills only the middle of the box
    } else {
      const d = box.diag * 1.25;
      eye = [c[0] + d * Math.cos(el) * Math.sin(az), c[1] + d * Math.sin(el), c[2] - d * Math.cos(el) * Math.cos(az)];
      tan = Math.tan(0.31) / zoom;
    }
    tan *= Math.max(1, 1.25 / aspect);
    const fwd = unit(sub(c, eye)), right = unit(cross(fwd, [0, 1, 0]));
    return { eye, fwd, right, up: cross(right, fwd), fov: [tan * aspect, tan] };
  }

  function draw() {
    const r = stage.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    for (const c of [glCanvas, lines]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const cam = camera(w / h);
    gl.viewport(0, 0, w, h);
    for (const k of ['eye', 'right', 'up', 'fwd']) gl.uniform3fv(U(k), cam[k]);
    gl.uniform2fv(U('fov'), cam.fov);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const g = lines.getContext('2d'); g.clearRect(0, 0, w, h);
    const P = p => { const v = sub(p, cam.eye), z = dot(v, cam.fwd);
      return z > 0 && [(dot(v, cam.right) / z / cam.fov[0] + 1) * w / 2, (1 - dot(v, cam.up) / z / cam.fov[1]) * h / 2]; };
    g.strokeStyle = 'rgba(220,228,240,.3)'; g.lineWidth = dpr; g.beginPath();
    for (const [a, b] of D.edges) { const p = P(a), q = P(b); if (p && q) { g.moveTo(...p); g.lineTo(...q); } }
    g.stroke();
    if (!fromSun) {
      g.font = `${12 * dpr}px system-ui, sans-serif`; g.fillStyle = 'rgba(217,224,234,.9)';
      for (const t of D.ticks) { const p = P(t.pos); if (p) g.fillText(t.text, p[0] + 5 * dpr, p[1] - 5 * dpr); }
    }
  }

  function frame(now) {
    queued = false;
    if (!visible || !box) return;
    if (spin) { az += Math.min(now - last, 50) * 0.00015; dirty = true; }
    last = now;
    if (dirty) { dirty = false; draw(); }
    wake();
  }

  const turn = (dx, dy) => {
    if (fromSun) { fromSun = false; az = 0; el = 0; }
    az -= dx; el = Math.max(-1.45, Math.min(1.45, el + dy)); spin = false; dirty = true;
  };
  const setZoom = z => { zoom = Math.max(0.6, Math.min(4, z)); dirty = true; };
  function bind() {
    let from = null;
    stage.addEventListener('pointerdown', e => { if (e.isPrimary) { from = [e.clientX, e.clientY]; stage.setPointerCapture(e.pointerId); } });
    stage.addEventListener('pointermove', e => {
      if (!from || !e.isPrimary) return;
      turn((e.clientX - from[0]) * 0.008, (e.clientY - from[1]) * 0.008); from = [e.clientX, e.clientY];
    });
    for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, () => { from = null; });
    stage.addEventListener('keydown', e => {
      const step = { ArrowLeft: [-.1, 0], ArrowRight: [.1, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key];
      if (step) turn(...step); else if (e.key === '+' || e.key === '=') setZoom(zoom * 1.25); else if (e.key === '-') setZoom(zoom * 0.8); else return;
      e.preventDefault();
    });
    root.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const d = b.dataset;
      if (d.volume) pick(d.volume);
      else if (d.zoom) setZoom(zoom * d.zoom);
      else { spin = false; zoom = 1; fromSun = d.view === 'sun'; if (!fromSun) { az = Math.PI / 2; el = 0; } dirty = true; }
    }));
    new ResizeObserver(() => { dirty = true; }).observe(stage);
  }
});
})();
