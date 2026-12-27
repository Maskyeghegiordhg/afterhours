"use client";
/**
 * A cinema auditorium, drawn live. The film (any <video>, or an idle light show) is the real light
 * source: its colours are sampled a few times a second and spill onto the walls, floor and seats.
 */
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { SeatId as Seat } from "./library/seats";

export interface Guest {
  id: string;
  name: string;
  /** any CSS colour */
  colour: string;
  speaking?: boolean;
}
const SCREEN_W = 20;
const SCREEN_Z = -15;
const SCREEN_Y = 6.4;
const ROWS = 8;
const ROW_GAP = 2.15;
const RISE = 0.42;
const FIRST_ROW = -3;
const rowZ = (r: number) => FIRST_ROW + r * ROW_GAP;
const rowY = (r: number) => r * RISE;

const VIEW: Record<Seat, [x: number, y: number, z: number]> = {
  front: [0, rowY(1) + 2.1, rowZ(1)],
  middle: [0, rowY(4) + 2.3, rowZ(4) + 0.3],
  back: [0, rowY(7) + 2.6, rowZ(7) + 0.6],
  balcony: [0, 9.4, rowZ(7) + 5],
};
/** Seats two rows ahead of the middle one, filled from the middle out. */
const GUEST_SPOTS: [row: number, seat: number][] = [
  [2, -1.5], [2, 1.5], [2, -2.5], [2, 2.5], [1, -0.5], [1, 0.5], [1, -2.5],
];

export function Theatre3D({ video, seat = "middle", guests = [], backdrop = false, className = "", onFailed }: {
  video?: HTMLVideoElement | null;
  seat?: Seat;
  guests?: Guest[];
  /** Home page: no interaction beyond a gentle parallax. */
  backdrop?: boolean;
  className?: string;
  onFailed?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ setVideo(v: HTMLVideoElement | null): void; setSeat(s: Seat): void; setGuests(g: Guest[]): void } | null>(null);
  const [shown, setShown] = useState(false);
  const failed = useRef(onFailed);
  failed.current = onFailed;

  useEffect(() => {
    const el = host.current!;
    let built: ReturnType<typeof build>;
    try {
      built = build(el, backdrop);
    } catch {
      // No WebGL (blocked GPU, old device): the flat picture underneath simply stays.
      failed.current?.();
      return;
    }
    api.current = built;
    const id = requestAnimationFrame(() => setShown(true));
    return () => {
      cancelAnimationFrame(id);
      api.current = null;
      built.dispose();
    };
  }, [backdrop]);
  useEffect(() => api.current?.setVideo(video ?? null), [video]);
  useEffect(() => api.current?.setSeat(seat), [seat]);
  const key = JSON.stringify(guests);
  useEffect(() => api.current?.setGuests(JSON.parse(key) as Guest[]), [key]);

  return <div ref={host} aria-hidden="true" data-testid="theatre-3d" className={`transition-opacity duration-1000 ${shown ? "opacity-100" : "opacity-0"} ${backdrop ? "pointer-events-none" : "cursor-grab touch-none active:cursor-grabbing"} ${className}`} />;
}

function build(el: HTMLElement, backdrop: boolean) {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
    // Without a real GPU the processor would have to draw this. Decoration isn't worth that; a seat someone asked for is.
    failIfMajorPerformanceCaveat: backdrop,
  });
  // Chrome doesn't count its own software renderer as a caveat, so ask by name.
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (backdrop && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpu)) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw new Error("software rendering");
  }
  let quality = Math.min(devicePixelRatio || 1, backdrop ? 1.25 : 1.75);
  renderer.setPixelRatio(quality);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = "display:block;width:100%;height:100%";
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#05060a");
  scene.fog = new THREE.Fog("#05060a", 22, 62);
  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 120);

  /* ---------- hall ---------- */
  const mat = (color: string, rough = 0.95) => keep(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 }));
  const box = keep(new THREE.BoxGeometry(1, 1, 1));
  const put = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const b = new THREE.Mesh(box, m);
    b.position.set(x, y, z);
    b.scale.set(w, h, d);
    scene.add(b);
    return b;
  };
  const wall = mat("#3a334b");
  const panel = mat("#5a4c70", 0.8);
  const floor = mat("#1f1c28", 0.55);
  const stage = mat("#16141d", 0.35);
  put(wall, 0, 6, SCREEN_Z - 1.2, 44, 22, 0.5);
  put(wall, 0, 6, 26, 44, 22, 0.5);
  put(wall, -17, 6, 5, 0.5, 22, 44);
  put(wall, 17, 6, 5, 0.5, 22, 44);
  put(mat("#14121b"), 0, 15.4, 5, 44, 0.5, 44);
  put(floor, 0, -0.25, -9, 34, 0.5, 14);
  put(stage, 0, 0.35, SCREEN_Z + 1.1, 27, 0.7, 3);
  for (let r = 0; r < ROWS + 3; r++) put(floor, 0, rowY(r) / 2 - 0.2, rowZ(r) + 0.3, 34, rowY(r) + 0.1, ROW_GAP);
  // Acoustic fins catch the film's light along both walls.
  const glowMat = keep(new THREE.MeshBasicMaterial({ color: "#ffb37a" }));
  for (const side of [-1, 1])
    for (let i = 0; i < 9; i++) {
      const z = SCREEN_Z + 3 + i * 3.6;
      put(panel, side * 16.3, 6.2, z, 0.9, 11.5, 0.45);
      if (i % 2) put(glowMat, side * 15.8, 3.6, z, 0.06, 0.5, 0.12);
    }
  // Aisle lights
  const aisle = keep(new THREE.MeshBasicMaterial({ color: "#7d6a55" }));
  for (let r = 0; r < ROWS; r++) for (const s of [-1, 1]) put(aisle, s * 10.6, rowY(r) + 0.04, rowZ(r) - ROW_GAP / 2 + 0.35, 1.2, 0.03, 0.05);

  // Ceiling stars
  const starPos: number[] = [];
  for (let i = 0; i < 420; i++) {
    const a = Math.sin(i * 127.1) * 43758.5453;
    const b = Math.sin(i * 311.7) * 24634.6345;
    starPos.push((a - Math.floor(a) - 0.5) * 32, 15, SCREEN_Z + (b - Math.floor(b)) * 36);
  }
  const starGeo = keep(new THREE.BufferGeometry());
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
  const starMat = keep(new THREE.PointsMaterial({ color: "#cfd4ff", size: 0.07, transparent: true, opacity: 0.75, fog: false }));
  scene.add(new THREE.Points(starGeo, starMat));

  /* ---------- seats ---------- */
  const seatMat = keep(new THREE.MeshStandardMaterial({ color: "#8a2b45", roughness: 0.75 }));
  const armMat = mat("#141218", 0.5);
  const xs: number[] = [];
  for (let i = 0; i < 16; i++) xs.push((i - 7.5) * 1.22);
  const count = xs.length * ROWS;
  const back = new THREE.InstancedMesh(keep(new THREE.CapsuleGeometry(0.42, 0.62, 4, 10)), seatMat, count);
  const base = new THREE.InstancedMesh(box, seatMat, count);
  const arms = new THREE.InstancedMesh(box, armMat, count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, 0, 0));
  const flat = new THREE.Quaternion();
  let n = 0;
  for (let r = 0; r < ROWS; r++)
    for (const x of xs) {
      const y = rowY(r);
      const z = rowZ(r);
      back.setMatrixAt(n, m.compose(new THREE.Vector3(x, y + 0.92, z + 0.3), q, new THREE.Vector3(1.12, 0.92, 0.42)));
      base.setMatrixAt(n, m.compose(new THREE.Vector3(x, y + 0.46, z - 0.14), flat, new THREE.Vector3(0.9, 0.22, 0.8)));
      arms.setMatrixAt(n, m.compose(new THREE.Vector3(x + 0.61, y + 0.6, z - 0.08), flat, new THREE.Vector3(0.13, 0.5, 0.8)));
      n++;
    }
  scene.add(back, base, arms);

  /* ---------- screen ---------- */
  const idle = idleReel();
  trash.push(idle.texture);
  const screenMat = keep(new THREE.MeshBasicMaterial({ map: idle.texture, toneMapped: false, fog: false }));
  const screen = new THREE.Mesh(curved(SCREEN_W, 9), screenMat);
  screen.position.set(0, SCREEN_Y, SCREEN_Z);
  scene.add(screen);
  const maskMat = keep(new THREE.MeshBasicMaterial({ color: "#000", fog: false }));
  const mask = new THREE.Mesh(curved(SCREEN_W + 0.7, 9.7), maskMat);
  mask.position.set(0, SCREEN_Y, SCREEN_Z - 0.12);
  scene.add(mask);
  const haloTex = keep(radial());
  const haloMat = keep(new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.55 }));
  const halo = new THREE.Mesh(keep(new THREE.PlaneGeometry(46, 27)), haloMat);
  halo.position.set(0, SCREEN_Y, SCREEN_Z - 0.5);
  scene.add(halo);

  /* ---------- light from the picture ---------- */
  scene.add(new THREE.HemisphereLight("#7d83c4", "#3a2430", backdrop ? 1.5 : 0.75));
  const spill = [-7, 0, 7].map((x) => {
    const l = new THREE.PointLight("#fff", 0, 46, 1.35);
    l.position.set(x, SCREEN_Y - 0.6, SCREEN_Z + 4);
    scene.add(l);
    return { light: l, target: new THREE.Color(0, 0, 0) };
  });
  const sample = document.createElement("canvas");
  sample.width = 12;
  sample.height = 6;
  const sctx = sample.getContext("2d", { willReadFrequently: true })!;

  // Projector beam and the dust floating in it
  const beamMat = keep(new THREE.MeshBasicMaterial({ color: "#fff", transparent: true, opacity: 0.02, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  const beamGeo = keep(new THREE.CylinderGeometry(0.12, 6.4, 38, 4, 1, true));
  beamGeo.rotateY(Math.PI / 4);
  beamGeo.scale(1.5, 1, 0.68);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, 9.2, SCREEN_Z + 19);
  beam.rotation.x = Math.PI / 2 - 0.15;
  scene.add(beam);
  const dustN = 260;
  const dust = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN; i++) dust.set([(Math.random() - 0.5) * 16, 2 + Math.random() * 9, SCREEN_Z + 4 + Math.random() * 24], i * 3);
  const dustGeo = keep(new THREE.BufferGeometry());
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dust, 3));
  const dustMat = keep(new THREE.PointsMaterial({ map: haloTex, color: "#fff", size: 0.07, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(new THREE.Points(dustGeo, dustMat));

  /* ---------- friends ---------- */
  const people = new THREE.Group();
  scene.add(people);
  const headGeo = keep(new THREE.SphereGeometry(0.29, 20, 16));
  const bodyGeo = keep(new THREE.CapsuleGeometry(0.4, 0.5, 4, 12));
  const personMat = mat("#2a2734", 0.9);
  let personal: { dispose(): void }[] = [];
  let rings: { mesh: THREE.Mesh; speaking: boolean }[] = [];
  function setGuests(guests: Guest[]) {
    people.clear();
    personal.forEach((x) => x.dispose());
    personal = [];
    rings = [];
    guests.slice(0, GUEST_SPOTS.length).forEach((g, i) => {
      const [r, s] = GUEST_SPOTS[i]!;
      const at = new THREE.Vector3(s * 1.22, rowY(r), rowZ(r));
      const head = new THREE.Mesh(headGeo, personMat);
      head.position.set(at.x, at.y + 1.92, at.z);
      const body = new THREE.Mesh(bodyGeo, personMat);
      body.position.set(at.x, at.y + 1.16, at.z);
      body.scale.set(1.15, 1, 0.7);
      const ringMat = new THREE.MeshBasicMaterial({ color: g.colour, transparent: true, opacity: g.speaking ? 1 : 0.45, fog: false });
      const ringGeo = new THREE.TorusGeometry(0.4, 0.022, 8, 40);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.copy(head.position);
      const tex = nameTag(g.name);
      const tagMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, fog: false });
      const tag = new THREE.Sprite(tagMat);
      tag.position.set(at.x, at.y + 1.72, at.z + 0.4); // on the back of their head, never over the film
      tag.scale.set(0.96, 0.24, 1);
      personal.push(ringMat, ringGeo, tex, tagMat);
      rings.push({ mesh: ring, speaking: !!g.speaking });
      people.add(head, body, ring, tag);
    });
  }

  /* ---------- the film ---------- */
  let video: HTMLVideoElement | null = null;
  let videoTex: THREE.VideoTexture | null = null;
  let aspect = 0;
  function setVideo(v: HTMLVideoElement | null) {
    video = v;
    videoTex?.dispose();
    videoTex = null;
    aspect = 0;
    if (v) {
      videoTex = new THREE.VideoTexture(v);
      videoTex.colorSpace = THREE.SRGBColorSpace;
      videoTex.generateMipmaps = false;
      videoTex.minFilter = THREE.LinearFilter;
    }
    screenMat.map = videoTex ?? idle.texture;
    screenMat.needsUpdate = true;
  }
  /** The masking moves to the film's own shape, like curtains in a real hall. */
  function fitScreen() {
    const a = video?.videoWidth ? video.videoWidth / video.videoHeight : 16 / 9;
    if (Math.abs(a - aspect) < 0.01) return;
    aspect = a;
    let w = SCREEN_W;
    let h = w / a;
    if (h > 11) (h = 11), (w = h * a);
    screen.geometry.dispose();
    screen.geometry = curved(w, h);
    mask.geometry.dispose();
    mask.geometry = curved(w + 0.7, h + 0.7);
  }

  /* ---------- camera ---------- */
  const eye = new THREE.Vector3(...VIEW.back);
  const goal = new THREE.Vector3(...VIEW.middle);
  const look = { yaw: 0, pitch: 0, tYaw: 0, tPitch: 0 };
  let zoom = 1;
  let zoomGoal = 1;
  const setSeat = (s: Seat) => {
    goal.set(...VIEW[s]);
    look.tYaw = look.tPitch = 0;
    zoomGoal = 1;
  };
  let drag: { x: number; y: number; yaw: number; pitch: number } | null = null;
  const clamp = THREE.MathUtils.clamp;
  const onDown = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY, yaw: look.tYaw, pitch: look.tPitch };
    el.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (backdrop) {
      look.tYaw = (0.5 - e.clientX / innerWidth) * 0.16;
      look.tPitch = (0.5 - e.clientY / innerHeight) * 0.07;
    } else if (drag) {
      look.tYaw = clamp(drag.yaw + (e.clientX - drag.x) * 0.0032, -2.6, 2.6);
      look.tPitch = clamp(drag.pitch + (e.clientY - drag.y) * 0.0026, -0.6, 0.9);
    }
  };
  const onUp = () => (drag = null);
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    zoomGoal = clamp(zoomGoal - e.deltaY * 0.001, 0.75, 2.4);
  };
  if (backdrop) addEventListener("pointermove", onMove, { passive: true });
  else {
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });
  }

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = el;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();

  /* ---------- loop ---------- */
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const target = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const mix = new THREE.Color();
  const glow = new THREE.Color();
  let last = performance.now();
  let sampled = 0;
  let visible = true;
  const io = new IntersectionObserver(([e]) => (visible = !!e?.isIntersecting));
  io.observe(el);

  function readPicture() {
    const src = video && video.readyState >= 2 ? video : video ? null : idle.canvas;
    if (!src) return spill.forEach((s) => s.target.setRGB(0.02, 0.02, 0.03));
    try {
      sctx.drawImage(src, 0, 0, 12, 6);
      const d = sctx.getImageData(0, 0, 12, 6).data;
      spill.forEach((s, i) => {
        let r = 0, g = 0, b = 0;
        for (let y = 0; y < 6; y++)
          for (let x = i * 4; x < i * 4 + 4; x++) {
            const p = (y * 12 + x) * 4;
            r += d[p]!;
            g += d[p + 1]!;
            b += d[p + 2]!;
          }
        s.target.setRGB(r / 6120, g / 6120, b / 6120, THREE.SRGBColorSpace);
      });
    } catch {
      spill.forEach((s) => s.target.setRGB(0.25, 0.25, 0.3)); // picture we may not read: neutral light
    }
  }

  // Slow graphics: draw fewer pixels first. The home page then settles on a still picture.
  let frames = 0;
  let since = 0;
  function keepUp(now: number) {
    if (!since || now - last > 2000) return void ((since = now), (frames = 0));
    frames++;
    if (now - since < 1500) return;
    const average = (now - since) / frames;
    since = now;
    frames = 0;
    if (average < 45) return;
    if (quality > 0.6) {
      quality = Math.max(0.6, quality * 0.65);
      renderer.setPixelRatio(quality);
      resize();
    } else if (backdrop) renderer.setAnimationLoop(null);
  }

  function frame(now: number) {
    if (!visible || document.hidden) return;
    keepUp(now);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    if (!video) idle.draw(calm ? 6 : t);
    if (now - sampled > 90) {
      sampled = now;
      readPicture();
    }
    fitScreen();
    const k = 1 - Math.exp(-dt * 7);
    glow.setRGB(0, 0, 0);
    for (const s of spill) {
      s.light.color.lerp(s.target, k);
      s.light.intensity = backdrop ? 420 : 210;
      glow.add(mix.copy(s.light.color).multiplyScalar(1 / 3));
    }
    haloMat.color.copy(glow);
    beamMat.color.copy(glow);
    dustMat.color.copy(glow).addScalar(0.04);

    if (!calm) {
      const p = dustGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < dustN; i++) {
        p.array[i * 3] = p.array[i * 3]! + Math.sin(t * 0.3 + i) * 0.0016;
        const y = p.array[i * 3 + 1]! + 0.0022;
        p.array[i * 3 + 1] = y > 11 ? 2 : y;
      }
      p.needsUpdate = true;
    }
    rings.forEach((r) => r.mesh.scale.setScalar(r.speaking ? 1.06 + Math.sin(t * 9) * 0.07 : 1));

    const ease = 1 - Math.exp(-dt * (calm ? 60 : 2.6));
    eye.lerp(goal, ease);
    const quick = 1 - Math.exp(-dt * (backdrop ? 2 : 10));
    look.yaw += (look.tYaw - look.yaw) * quick;
    look.pitch += (look.tPitch - look.pitch) * quick;
    zoom += (zoomGoal - zoom) * quick;
    // Narrow windows need a wider view to keep the whole screen in frame.
    const fit = camera.aspect < 1.5 ? Math.min(2.1, 1.5 / camera.aspect) : 1;
    camera.fov = clamp((THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(26)) * fit)) * 2) / zoom, 14, 105);
    camera.updateProjectionMatrix();
    camera.position.copy(eye);
    if (!calm) camera.position.y += Math.sin(t * 0.7) * 0.012;
    target.set(0, SCREEN_Y - 0.5, SCREEN_Z);
    dir.copy(target).sub(eye).normalize();
    const yaw = Math.atan2(-dir.x, -dir.z) + look.yaw;
    const pitch = Math.asin(dir.y) + look.pitch;
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(frame);

  return {
    setVideo,
    setSeat,
    setGuests,
    dispose() {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      io.disconnect();
      removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", onWheel);
      videoTex?.dispose();
      screen.geometry.dispose();
      mask.geometry.dispose();
      [back, base, arms].forEach((x) => x.dispose());
      [...trash, ...personal].forEach((x) => x.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

/** A gently curved cinema screen (edges come toward the audience). */
function curved(w: number, h: number) {
  const g = new THREE.PlaneGeometry(w, h, 32, 1);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setZ(i, (p.getX(i) / 10) ** 2 * 0.9);
  return g;
}

function radial() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.45, "rgba(255,255,255,.35)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function nameTag(name: string) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const x = c.getContext("2d")!;
  x.font = "600 27px system-ui, sans-serif";
  let text = name;
  while (x.measureText(text).width > 200 && text.length > 2) text = `${text.slice(0, -2)}…`;
  const w = x.measureText(text).width + 36;
  x.fillStyle = "rgba(10,12,20,.72)";
  x.beginPath();
  x.roundRect(128 - w / 2, 10, w, 44, 22);
  x.fill();
  x.fillStyle = "#f5f5fa";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** What plays when no film is on: a slow moonrise over layered hills. */
function idleReel() {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const x = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const palettes = [
    ["#1b1247", "#7a3b8f", "#ff9e7a", "#ffe0b0"],
    ["#06223f", "#1f6f8f", "#7fe0d0", "#e8fff4"],
    ["#2a0a2e", "#a02c5c", "#ff7d5c", "#ffd9a0"],
  ].map((p) => p.map((c) => new THREE.Color(c)));
  const c = new THREE.Color();
  let drawn = 0;
  return {
    canvas,
    texture,
    draw(t: number) {
      if (t - drawn < 1 / 30 && drawn) return;
      drawn = t;
      const phase = t / 14;
      const a = palettes[Math.floor(phase) % 3]!;
      const b = palettes[(Math.floor(phase) + 1) % 3]!;
      const f = THREE.MathUtils.smoothstep(phase % 1, 0.55, 1);
      const col = (i: number, dark = 1) => c.copy(a[i]!).lerp(b[i]!, f).multiplyScalar(dark).getStyle();
      const sky = x.createLinearGradient(0, 0, 0, 540);
      sky.addColorStop(0, col(0));
      sky.addColorStop(0.5, col(1));
      sky.addColorStop(0.8, col(2));
      x.fillStyle = sky;
      x.fillRect(0, 0, 960, 540);
      x.fillStyle = "rgba(255,255,255,.8)";
      for (let i = 0; i < 70; i++) {
        x.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(t * 0.6 + i * 2.1));
        x.fillRect((i * 137.5) % 960, (i * 61.8) % 250, 2, 2);
      }
      x.globalAlpha = 1;
      const mx = 480 + Math.sin(t * 0.05) * 90;
      const my = 215 + Math.cos(t * 0.05) * 18;
      const halo = x.createRadialGradient(mx, my, 40, mx, my, 270);
      halo.addColorStop(0, "rgba(255,240,215,.6)");
      halo.addColorStop(1, "rgba(255,240,215,0)");
      x.fillStyle = halo;
      x.fillRect(0, 0, 960, 540);
      x.fillStyle = col(3);
      x.beginPath();
      x.arc(mx, my, 84, 0, 7);
      x.fill();
      for (let l = 0; l < 4; l++) {
        x.fillStyle = col(l < 2 ? 1 : 0, 0.75 - l * 0.17);
        x.beginPath();
        x.moveTo(0, 540);
        for (let px = 0; px <= 960; px += 12) {
          const u = px * (0.0042 + l * 0.0011) + t * (0.02 + l * 0.022) + l * 9;
          x.lineTo(px, 330 + l * 48 - Math.sin(u) * 34 - Math.sin(u * 2.7) * 13 - Math.sin(u * 6.1) * 4);
        }
        x.lineTo(960, 540);
        x.fill();
      }
      texture.needsUpdate = true;
    },
  };
}
