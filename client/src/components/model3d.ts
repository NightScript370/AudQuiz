// Draws an animated .glb model in a transparent box. Loaded only when a mascot has a model
// (it brings in three.js); use it through MascotModel.tsx.
import * as THREE from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { pickAnimation } from "../../../shared/types";

/** The canvas is this much bigger than its box, so a jump or a raised arm isn't cut off. */
export const MODEL_SPILL = 1.4;
const FOV = 25;
const FADE_SEC = 0.25;

export interface Model3d {
  /** Plays an animation by name (null = the idle one). `once`: plays through, then goes back to idle. */
  play(name: string | null, idle: string | null, once: boolean): void;
  /** Degrees; positive turns it toward the screen's right. */
  turn(degrees: number): void;
  /** Stops drawing while something else is shown in its place. */
  show(on: boolean): void;
  dispose(): void;
}

/** Rejects when the file can't be read or this computer can't draw 3D. `still`: poses without moving. */
export async function showModel(canvas: HTMLCanvasElement, url: string, opts: { still: boolean; onLost: () => void }): Promise<Model3d> {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps colors true without burning out
  const draco = new DRACOLoader().setDecoderPath("/draco/");
  const scene = new THREE.Scene();
  const free = () => {
    draco.dispose();
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      (o as THREE.SkinnedMesh).skeleton?.dispose();
      for (const m of mesh.material ? [mesh.material].flat() : []) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
        m.dispose();
      }
    });
    scene.environment?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };

  try {
    // A .glb holds everything itself: never follow addresses inside an uploaded file.
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((u) => (u === url || u.startsWith("blob:") || u.startsWith("data:") ? u : "data:,"));
    const gltf = await new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder).loadAsync(url);

    const env = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    scene.environment = env.fromScene(room, 0.04).texture;
    scene.environmentIntensity = 0.65;
    room.dispose();
    env.dispose();
    const sun = new THREE.DirectionalLight(0xffffff, 1);
    sun.position.set(1, 2, 3);
    scene.add(sun);

    const pivot = new THREE.Group();
    pivot.add(gltf.scene);
    scene.add(pivot);
    const mixer = new THREE.AnimationMixer(gltf.scene);
    const names = gltf.animations.map((a) => a.name);

    let current: THREE.AnimationAction | null = null;
    let looping = true;
    let idleName: string | null = null;
    const start = (name: string | null, once: boolean, fade: boolean) => {
      const clip = gltf.animations.find((a) => a.name === name);
      if (!clip) return;
      const next = mixer.clipAction(clip);
      if (next === current && !once && looping) return; // already at it
      const before = current;
      current = next;
      looping = !once;
      next.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = true;
      next.setEffectiveWeight(1).play();
      if (before && before !== next) {
        if (fade) next.crossFadeFrom(before, FADE_SEC, false);
        else before.stop();
      }
    };
    mixer.addEventListener("finished", (e) => {
      if (e.action === current && !looping) start(idleName, false, true);
    });

    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
    // Fits the model standing in its idle pose (not the arms-out pose many files are stored in).
    const frame = () => {
      scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene, true);
      if (box.isEmpty()) throw new Error("Nothing to show in this model");
      const size = box.getSize(new THREE.Vector3());
      const mid = box.getCenter(new THREE.Vector3());
      gltf.scene.position.x -= mid.x;
      gltf.scene.position.z -= mid.z;
      gltf.scene.position.y -= box.min.y;
      const side = Math.max(size.y, size.x, size.z) || 1;
      const view = side * MODEL_SPILL;
      const far = view / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2)) + size.z / 2;
      camera.position.set(0, view / 2 - side * 0.03, far);
      camera.near = far / 100;
      camera.far = far * 10;
      camera.updateProjectionMatrix();
    };

    const draw = () => renderer.render(scene, camera);
    const fit = () => {
      const px = Math.max(1, Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio)));
      renderer.setPixelRatio(1);
      renderer.setSize(px, px, false);
      draw();
    };

    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      mixer.update(Math.min(0.1, (now - last) / 1000)); // no leap after a pause
      last = now;
      draw();
    };
    const run = (on: boolean) => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (!on) return;
      last = performance.now();
      if (opts.still) draw();
      else raf = requestAnimationFrame(tick);
    };

    let framed = false;
    let disposed = false;
    const size = new ResizeObserver(fit);
    const lost = (e: Event) => {
      e.preventDefault();
      if (!disposed) opts.onLost();
    };
    canvas.addEventListener("webglcontextlost", lost);

    return {
      play(name, idle, once) {
        idleName = pickAnimation(names, idle, null);
        if (!framed) {
          start(idleName, false, false);
          mixer.update(0);
          frame();
          framed = true;
          size.observe(canvas);
        }
        const wanted = pickAnimation(names, name, idle);
        start(wanted, once && wanted === name, !opts.still);
        if (opts.still) {
          mixer.update(0);
          draw();
        }
      },
      turn(degrees) {
        pivot.rotation.y = THREE.MathUtils.degToRad(degrees);
        if (framed && !raf) draw();
      },
      show: run,
      dispose() {
        disposed = true;
        run(false);
        size.disconnect();
        mixer.stopAllAction();
        free();
      },
    };
  } catch (e) {
    free();
    throw e;
  }
}
