import {
  ACESFilmicToneMapping,
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Shape,
  Vector3,
  WebGLRenderer,
  type Material,
} from "three";

/** A tiny procedural scene: no models, image textures, shadows or continuous loop. */
export function createNovaEmblem(
  host: HTMLElement,
  pointerTarget: HTMLElement,
  onContextLost: () => void
): () => void {
  const renderer = new WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
    stencil: false,
  });
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  let frame = 0;
  let disposed = false;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    pointerTarget.removeEventListener("pointermove", onPointerMove);
    pointerTarget.removeEventListener("pointerleave", onPointerLeave);
    renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };

  const scene = new Scene();
  const camera = new OrthographicCamera(-1.8, 1.8, 1.8, -1.8, 0.1, 20);
  camera.position.z = 6;
  const emblem = new Group();
  const restX = 0.12;
  const restY = -0.24;
  let targetX = restX;
  let targetY = restY;
  emblem.rotation.set(restX, restY, -0.08);

  function render() {
    frame = 0;
    if (disposed) return;
    const dx = targetX - emblem.rotation.x;
    const dy = targetY - emblem.rotation.y;
    const moving = Math.abs(dx) + Math.abs(dy) > 0.001;
    emblem.rotation.x = moving ? emblem.rotation.x + dx * 0.14 : targetX;
    emblem.rotation.y = moving ? emblem.rotation.y + dy * 0.14 : targetY;
    renderer.render(scene, camera);
    if (moving) frame = requestAnimationFrame(render);
  }

  function invalidate() {
    if (!disposed && !frame) frame = requestAnimationFrame(render);
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType !== "mouse") return;
    const rect = pointerTarget.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
    targetX = restX - y * 0.14;
    targetY = restY + x * 0.25;
    invalidate();
  }

  function onPointerLeave() {
    targetX = restX;
    targetY = restY;
    invalidate();
  }

  function handleContextLost(event: Event) {
    event.preventDefault();
    onContextLost();
  }

  try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const tile = new Shape();
    const edge = 1.14;
    const radius = 0.48;
    tile.moveTo(-edge + radius, -edge);
    tile.lineTo(edge - radius, -edge);
    tile.quadraticCurveTo(edge, -edge, edge, -edge + radius);
    tile.lineTo(edge, edge - radius);
    tile.quadraticCurveTo(edge, edge, edge - radius, edge);
    tile.lineTo(-edge + radius, edge);
    tile.quadraticCurveTo(-edge, edge, -edge, edge - radius);
    tile.lineTo(-edge, -edge + radius);
    tile.quadraticCurveTo(-edge, -edge, -edge + radius, -edge);

    const tileGeometry = new ExtrudeGeometry(tile, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.045,
      bevelSegments: 3,
      curveSegments: 8,
      steps: 1,
    });
    tileGeometry.center();
    geometries.push(tileGeometry);
    const tileMaterial = new MeshPhysicalMaterial({
      color: "#0e0e0e",
      metalness: 0.55,
      roughness: 0.28,
      clearcoat: 0.8,
    });
    materials.push(tileMaterial);
    emblem.add(new Mesh(tileGeometry, tileMaterial));

    const rimGeometry = new BufferGeometry().setFromPoints(
      tile.getPoints(40).map((point) => new Vector3(point.x, point.y, 0.145))
    );
    const rimMaterial = new LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.35 });
    geometries.push(rimGeometry);
    materials.push(rimMaterial);
    emblem.add(new LineLoop(rimGeometry, rimMaterial));

    const addBolt = (points: number[][], from: string, to: string, z: number) => {
      const shape = new Shape();
      points.forEach(([x, y], index) => {
        const px = (x - 12) * 0.107;
        const py = (12 - y) * 0.107;
        if (index === 0) shape.moveTo(px, py);
        else shape.lineTo(px, py);
      });
      shape.closePath();
      const geometry = new ExtrudeGeometry(shape, {
        depth: 0.09,
        bevelEnabled: true,
        bevelSize: 0.012,
        bevelThickness: 0.012,
        bevelSegments: 2,
        steps: 1,
      });
      geometries.push(geometry);
      const position = geometry.getAttribute("position");
      const fromColor = new Color(from);
      const toColor = new Color(to);
      const colors: number[] = [];
      for (let i = 0; i < position.count; i++) {
        const mix = Math.max(0, Math.min(1, (position.getX(i) + position.getY(i) + 1.5) / 3));
        const color = fromColor.clone().lerp(toColor, mix);
        colors.push(color.r, color.g, color.b);
      }
      geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
      const material = new MeshStandardMaterial({
        vertexColors: true,
        metalness: 0.25,
        roughness: 0.3,
        emissive: from,
        emissiveIntensity: 0.18,
      });
      materials.push(material);
      const mesh = new Mesh(geometry, material);
      mesh.position.z = z;
      emblem.add(mesh);
    };

    // Preserve the two offset triangles of the existing Nova mark, in the
    // landing page's monochrome palette (same values as NovaLogo tone="mono"):
    // darker upper piece, brighter lower piece, so the waist stays readable.
    addBolt([[15, 3], [6, 13.2], [15, 13.2]], "#6b6b6b", "#f5f5f5", 0.17);
    addBolt([[9.5, 21], [18, 10.8], [9.5, 10.8]], "#cfcfcf", "#ffffff", 0.25);
    scene.add(emblem, new AmbientLight("#ffffff", 1.5));
    const key = new DirectionalLight("#ffffff", 3.5);
    key.position.set(-3, 4, 6);
    const fill = new DirectionalLight("#bdbdbd", 1.6);
    fill.position.set(-4, 0, 2);
    const rim = new DirectionalLight("#e5e5e5", 2.2);
    rim.position.set(4, -2, 3);
    scene.add(key, fill, rim);

    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);
    host.appendChild(renderer.domElement);
    pointerTarget.addEventListener("pointermove", onPointerMove, { passive: true });
    pointerTarget.addEventListener("pointerleave", onPointerLeave);
    render();
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}
