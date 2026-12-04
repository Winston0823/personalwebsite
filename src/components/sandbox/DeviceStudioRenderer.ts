import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { deviceStudioMetrics, type StudioDevice, type StudioPose } from "./DeviceStudioGeometry";

function disposeModel(model: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
}

export function createDeviceRenderer(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  // Preconvolved CubeUV atlas of the studio's six softboxes. Its radiance
  // is stored as sRGB at 1/6 exposure to retain HDR in a small lossless file.
  const lighting = new THREE.TextureLoader().loadAsync("/models/sandbox/studio-softboxes.webp").then(texture => {
    texture.mapping = THREE.CubeUVReflectionMapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = false;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    scene.environment = texture;
    return texture;
  });
  scene.environmentIntensity = 6 * .94;
  // Real falloff across the frosted back and palm rest, which are both
  // almost perfectly planar. Position the lamps in body widths so the two
  // products can use the same light setup at their actual model scale.
  const key = new THREE.PointLight(0xe7f3f7);
  const kicker = new THREE.PointLight(0x8cdace);
  const fill = new THREE.DirectionalLight(0xe1e5ec, .5);
  fill.position.set(-2, 3, 3);
  scene.add(key, kicker, fill);

  const rig = new THREE.Group();
  scene.add(rig);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 3);
  const models = new Map<StudioDevice, Promise<THREE.Object3D>>();
  const loader = new GLTFLoader();
  let mounted: THREE.Object3D | undefined;
  let disposed = false;
  let lastWidth = 0, lastHeight = 0, lastDpr = 0;
  const pivot = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const glassOrigin = new THREE.Vector3();
  const bounds = new THREE.Box3();
  const modelBounds = new THREE.Box3();

  async function prepare(device: StudioDevice) {
    let task = models.get(device);
    if (!task) {
      task = Promise.all([loader.loadAsync(`/models/sandbox/${device}.glb`), lighting]).then(async ([asset]) => {
        const model = asset.scene;
        const glass = model.getObjectByName("DISPLAY");
        if (disposed || !(glass instanceof THREE.Mesh)) {
          disposeModel(model);
          throw new Error("Device screen unavailable");
        }
        // A depth-tested hole in the hardware layer reveals the live HTML
        // directly underneath. The deck, buttons and frame can pass in front
        // of the display even at grazing angles and when viewing underneath.
        const original = glass.material;
        glass.material = new THREE.MeshBasicMaterial({
          color: 0, opacity: 0, blending: THREE.NoBlending, side: THREE.FrontSide,
          depthTest: true, depthWrite: true, toneMapped: false,
        });
        for (const material of Array.isArray(original) ? original : [original]) material.dispose();
        await renderer.compileAsync(model, camera, scene);
        return model;
      });
      models.set(device, task);
      task.catch(() => models.delete(device));
    }
    return task;
  }

  function show(model: THREE.Object3D) {
    if (mounted) rig.remove(mounted);
    mounted = model;
    rig.add(model);
    // Bounds are kept in model space and transformed cheaply as the object
    // turns. The contact patch follows the lowest part of the device.
    rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
    rig.updateMatrixWorld(true);
    modelBounds.setFromObject(model);
  }

  function draw(device: StudioDevice, pose: StudioPose, width: number, height: number, scale: number) {
    const metrics = deviceStudioMetrics[device];
    const unit = metrics.glassWidth;
    key.position.set(-1.7 * unit, 1.6 * unit, 2.4 * unit);
    key.intensity = 15 * unit * unit;
    kicker.position.set(1.15 * unit, .9 * unit, -1.25 * unit);
    kicker.intensity = 3.2 * unit * unit;
    const density = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(2_400_000 / Math.max(1, width * height)));
    if (width !== lastWidth || height !== lastHeight || density !== lastDpr) {
      renderer.setPixelRatio(density);
      renderer.setSize(width, height, false);
      lastWidth = width; lastHeight = height; lastDpr = density;
    }
    const ppm = scale * pose.zoom * metrics.screenWidth / metrics.glassWidth;
    const centerX = width / 2 + pose.panX;
    const centerY = height / 2 + pose.panY - metrics.centerLift * ppm;
    camera.position.z = metrics.lensDistance;
    camera.far = 2 * metrics.lensDistance;
    camera.left = -centerX / ppm;
    camera.right = (width - centerX) / ppm;
    camera.top = centerY / ppm;
    camera.bottom = (centerY - height) / ppm;
    camera.updateProjectionMatrix();
    rig.rotation.set(pose.pitch, pose.yaw, pose.roll, "YXZ");
    pivot.set(0, metrics.pivotY, metrics.pivotZ);
    rig.position.copy(pivot).sub(offset.copy(pivot).applyQuaternion(rig.quaternion));
    rig.updateMatrixWorld(true);

    // Orthographic projection maps this flat glass to an exact CSS affine
    // transform, including its rotation and foreshortening. A perspective
    // transform on a moving live iframe can drop unrelated Chrome paint tiles.
    const axes = rig.matrixWorld.elements;
    const xScale = ppm * metrics.glassWidth / metrics.screenWidth;
    const yScale = ppm * metrics.glassHeight / metrics.screenHeight;
    glassOrigin.set(-metrics.glassWidth / 2, metrics.glassHeight / 2, 0).applyMatrix4(rig.matrixWorld);
    const coefficients = [
      axes[0] * xScale, -axes[1] * xScale,
      -axes[4] * yScale, axes[5] * yScale,
      centerX + glassOrigin.x * ppm, centerY - glassOrigin.y * ppm,
    ];
    const transform = `matrix(${coefficients.join(",")})`;
    const front = axes[10] > .0001;

    bounds.copy(modelBounds).applyMatrix4(rig.matrixWorld);
    const shadowY = centerY - (bounds.min.y - .001) * ppm;
    renderer.render(scene, camera);
    return {
      transform, front, shadowY,
      shadowX: centerX,
      shadowWidth: Math.max(.6 * metrics.glassWidth, bounds.max.x - bounds.min.x) * ppm * 1.35,
    };
  }
  return {
    prepare, show, draw,
    dispose() {
      disposed = true;
      // The driver may still be compiling when the user leaves the page.
      // Three needs the program handles until its async polling terminates.
      void Promise.allSettled([...models.values()]).then(results => {
        for (const result of results) if (result.status === "fulfilled") disposeModel(result.value);
        void lighting.then(texture => texture.dispose(), () => {});
        renderer.dispose();
      });
      models.clear();
    },
  };
}
