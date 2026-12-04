import {
  BoxGeometry, BufferGeometry, Color, EdgesGeometry, Float32BufferAttribute, Group, InstancedMesh,
  LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Object3D, OrthographicCamera,
  PlaneGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BLOCK_TYPES, DAY_WIDTH, formatMatrixTime, MINUTES_PER_DAY, RESOURCE_DEPTH, TIME_HEIGHT } from './matrixLayout';

const views = {
  week: [0.9, 0.72, 1.45],
  top: [0, 1, 0.0001],
  front: [-1, 0, 0],
};

function addGrid(scene, dayStep, resourceStep, dayCount, resourceCount, hourStep) {
  const width = dayStep * dayCount;
  const depth = resourceStep * resourceCount;
  const floor = new Mesh(new PlaneGeometry(width, depth), new MeshBasicMaterial({ color: '#111b29' }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.025;
  scene.add(floor);

  const x = width / 2;
  const z = depth / 2;
  const material = new LineBasicMaterial({ vertexColors: true });
  const makeLines = (addLines) => {
    const positions = [];
    const colors = [];
    addLines((from, to, shade) => {
      positions.push(...from, ...to);
      colors.push(...shade, ...shade);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    const lines = new LineSegments(geometry, material);
    scene.add(lines);
    return lines;
  };
  const floorLine = new Color('#37495e').toArray();
  const wallLine = new Color('#2c3c4e').toArray();
  const minorLine = new Color('#172333').toArray();
  const axisLine = new Color('#587693').toArray();
  const grid = makeLines((line) => {
    for (let day = 0; day <= dayCount; day++) {
      const left = -x + day * dayStep;
      line([left, 0, -z], [left, 0, z], floorLine);
    }
    for (let resource = 0; resource <= resourceCount; resource++) {
      const row = -z + resource * resourceStep;
      line([-x, 0, row], [x, 0, row], floorLine);
    }
  });
  const makeWall = (axis) => makeLines((line) => {
    for (let minute = 0; minute <= MINUTES_PER_DAY; minute += hourStep) {
      const y = TIME_HEIGHT * minute / MINUTES_PER_DAY;
      const shade = minute % 180 === 0 ? wallLine : minorLine;
      line([-x, y, -z], axis === 'x' ? [-x, y, z] : [x, y, -z], shade);
    }
  });
  const wallX = makeWall('x');
  const wallZ = makeWall('z');
  const resourceColumns = makeLines((line) => {
    for (let resource = 0; resource <= resourceCount; resource++) {
      const row = -z + resource * resourceStep;
      line([x, 0, row], [x, TIME_HEIGHT, row], floorLine);
    }
  });
  const timeAxis = makeLines((line) => line([0, 0, 0], [0, TIME_HEIGHT, 0], axisLine));
  return {
    wallX, wallZ, timeAxis, resourceColumns,
    dispose() {
      for (const object of [floor, grid, wallX, wallZ, resourceColumns, timeAxis]) {
        scene.remove(object);
        object.geometry.dispose();
      }
      floor.material.dispose();
      material.dispose();
    },
  };
}

function createBlockMaterial() {
  const material = new MeshBasicMaterial({ vertexColors: true });
  // Outline each visible face in screen pixels inside the existing instanced draw.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec2 blockUv;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>', '#include <uv_vertex>\nblockUv = uv;',
    );
    shader.fragmentShader = 'varying vec2 blockUv;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec2 uvDistance = min(blockUv, 1.0 - blockUv);
       vec2 pixels = uvDistance / clamp(fwidth(blockUv), vec2(0.00001), vec2(0.16));
       float edge = 1.0 - smoothstep(0.50, 1.55, min(pixels.x, pixels.y));
       outgoingLight *= mix(1.0, 0.15, edge);
       #include <opaque_fragment>`,
    );
  };
  return material;
}

export function createMatrixScene({ viewport, labels, onSelect, onUnavailable }) {
  const renderer = new WebGLRenderer({ powerPreference: 'low-power', antialias: true });
  const scene = new Scene();
  scene.background = new Color('#0a111c');
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Matriz de planificación 3D');
  viewport.prepend(canvas);

  let dayStep = DAY_WIDTH;
  let resourceStep = RESOURCE_DEPTH;
  let width = 0;
  let depth = 0;
  let frontView = false;
  let grid;
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 160);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI / 2;
  controls.minZoom = 0.55;
  controls.maxZoom = 5;
  const center = new Vector3(0, TIME_HEIGHT * 0.46, 0);
  let cameraOffset = 50;
  let insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const box = new BoxGeometry(1, 1, 1);
  const normals = box.getAttribute('normal');
  const faceColors = [];
  for (let index = 0; index < normals.count; index++) {
    const shade = normals.getY(index) > 0 ? 1 : normals.getZ(index) > 0 ? 0.79 : 0.63;
    faceColors.push(shade, shade, shade);
  }
  box.setAttribute('color', new Float32BufferAttribute(faceColors, 3));
  const material = createBlockMaterial();
  const outline = new LineSegments(new EdgesGeometry(box), new LineBasicMaterial({ color: '#f5fbff', depthTest: false, depthWrite: false }));
  outline.renderOrder = 1;
  outline.visible = false;
  scene.add(outline);
  const hourHighlights = new Group();
  const resourceHighlights = new Group();
  const highlightMaterial = new MeshBasicMaterial({ color: BLOCK_TYPES.gap.color, depthTest: false, depthWrite: false });
  const gapGuides = new LineSegments(new BufferGeometry(), new LineBasicMaterial({
    color: '#83ffb4', transparent: true, opacity: 0.84, depthTest: false, depthWrite: false,
  }));
  gapGuides.visible = false;
  gapGuides.renderOrder = 3;
  const movingGuides = new LineSegments(new BufferGeometry(), new LineBasicMaterial({
    color: '#f0d3ff', transparent: true, opacity: 0.86, depthTest: false, depthWrite: false,
  }));
  movingGuides.frustumCulled = false;
  movingGuides.visible = false;
  movingGuides.renderOrder = 4;
  scene.add(hourHighlights, resourceHighlights, gapGuides, movingGuides);
  const guideEdges = outline.geometry.getAttribute('position');
  const transform = new Object3D();
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const projected = new Vector3();
  const direction = new Vector3();
  const palette = Object.fromEntries(Object.entries(BLOCK_TYPES).map(([key, value]) => [key, new Color(value.color)]));
  const resourcePalette = new Map();
  let resourceColors = [];
  let colorMode = 'resource';
  let mesh;
  let blocks = [];
  let blockIndices;
  let frame = 0;
  let pixelWidth = 1;
  let pixelHeight = 1;
  let pressed;
  let transition;
  let selectionKey;
  const motionKey = (block) => block.motionId ? `${block.motionId}:${block.dayId}` : block.key;

  const anchors = [];
  const label = (text, axis, x, y, z, priority = false, color, value, endpoint = false) => {
    const element = document.createElement('span');
    element.dataset.axis = axis;
    element.textContent = text;
    labels.appendChild(element);
    anchors.push({ element, point: new Vector3(x, y, z), priority, axis, color, value, endpoint });
  };

  const updateResourceLabels = () => {
    for (const { element, color } of anchors) {
      if (!color) continue;
      if (colorMode === 'resource') element.style.setProperty('--resource-color', color);
      else element.style.removeProperty('--resource-color');
    }
  };

  const render = (time) => {
    frame = 0;
    if (transition) {
      const progress = Math.max(0, Math.min(1, (time - transition.start) / transition.duration));
      const eased = progress * progress * (3 - 2 * progress);
      const guidePositions = movingGuides.geometry.getAttribute('position');
      let offset = 0;
      for (const move of transition.moves) {
        transform.position.lerpVectors(move.from, move.to, eased);
        transform.scale.lerpVectors(move.fromScale, move.toScale, eased);
        transform.updateMatrix();
        mesh.setMatrixAt(move.index, transform.matrix);
        for (let vertex = 0; vertex < guideEdges.count; vertex++) {
          projected.fromBufferAttribute(guideEdges, vertex).applyMatrix4(transform.matrix).toArray(guidePositions.array, offset);
          offset += 3;
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      guidePositions.needsUpdate = true;
      updateSelection();
      if (progress < 1) requestRender();
      else {
        transition = null;
        movingGuides.visible = false;
        mesh.frustumCulled = true;
        mesh.computeBoundingSphere();
      }
    }
    camera.getWorldDirection(direction);
    const resourceFace = frontView && Math.abs(direction.x) > 0.998;
    const xSign = camera.matrixWorld.elements[0] >= 0 ? -1 : 1;
    const zSign = camera.matrixWorld.elements[2] >= 0 ? -1 : 1;
    if (grid) {
      grid.wallX.scale.x = direction.x > 0 ? -1 : 1;
      grid.wallZ.scale.z = direction.z > 0 ? -1 : 1;
      grid.resourceColumns.visible = resourceFace;
      grid.resourceColumns.scale.x = direction.x > 0 ? 1 : -1;
      grid.timeAxis.position.set(xSign * width / 2, 0, zSign * depth / 2);
      hourHighlights.position.copy(grid.timeAxis.position);
    }
    renderer.render(scene, camera);
    const placed = { day: [], resource: [], time: [] };
    for (const { element, point, axis } of anchors) {
      projected.copy(point);
      if (axis === 'time') {
        projected.x = xSign * (width / 2 + 0.6);
        projected.z = zSign * (depth / 2 + (resourceFace ? 0.62 : 0.32));
      } else if (resourceFace && axis === 'resource') {
        projected.y = -0.44;
      }
      projected.project(camera);
      const x = (projected.x + 1) * pixelWidth / 2;
      const y = (1 - projected.y) * pixelHeight / 2;
      const space = axis === 'day' ? (width / dayStep > 14 ? 19 : 33) : axis === 'resource' && !resourceFace ? 46 : 39;
      const hidden = Math.abs(projected.x) > 0.99 || Math.abs(projected.y) > 0.98
        || (resourceFace && axis === 'day')
        || (Math.abs(direction.y) > 0.98 && axis === 'time')
        || (Math.abs(direction.z) > 0.99 && axis === 'resource')
        || placed[axis].some(([left, top]) => Math.abs(x - left) < space && Math.abs(y - top) < 15);
      element.hidden = hidden;
      if (!hidden) {
        placed[axis].push([x, y]);
        element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      }
    }
  };
  const requestRender = () => { if (!frame) frame = window.requestAnimationFrame(render); };

  const fit = () => {
    camera.updateMatrixWorld();
    let horizontal = 0;
    let vertical = 0;
    for (const x of [-width / 2 - 1.5, width / 2 + 1.5]) {
      for (const y of [frontView ? -0.9 : 0, TIME_HEIGHT]) {
        for (const z of [-depth / 2 - (frontView ? 1.5 : 0.5), depth / 2 + 0.8]) {
          projected.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
          horizontal = Math.max(horizontal, Math.abs(projected.x));
          vertical = Math.max(vertical, Math.abs(projected.y));
        }
      }
    }
    const availableWidth = Math.max(pixelWidth * 0.58, pixelWidth - insets.left - insets.right);
    const availableHeight = Math.max(pixelHeight * 0.40, pixelHeight - insets.top - insets.bottom);
    const unitsPerPixel = 2.06 * Math.max(horizontal / availableWidth, vertical / availableHeight);
    const screenCenterX = (pixelWidth + insets.left - insets.right) / 2;
    const screenCenterY = (pixelHeight + insets.top - insets.bottom) / 2;
    camera.left = -screenCenterX * unitsPerPixel;
    camera.right = (pixelWidth - screenCenterX) * unitsPerPixel;
    camera.top = screenCenterY * unitsPerPixel;
    camera.bottom = (screenCenterY - pixelHeight) * unitsPerPixel;
    camera.updateProjectionMatrix();
  };

  const setView = (view) => {
    frontView = view === 'front';
    controls.target.copy(center);
    camera.position.set(...views[view]).normalize().multiplyScalar(cameraOffset).add(center);
    camera.zoom = 1;
    controls.update();
    fit();
    requestRender();
  };
  const setInsets = (nextInsets) => {
    insets = nextInsets;
    fit();
    requestRender();
  };
  const setAxes = (days, resources, hourStep, spacing) => {
    const monthly = days.length > 14;
    dayStep = DAY_WIDTH * spacing * (monthly ? 0.7 : 1);
    resourceStep = RESOURCE_DEPTH * spacing;
    width = days.length * dayStep;
    depth = resources.length * resourceStep;
    cameraOffset = Math.max(width, depth, TIME_HEIGHT) * 2 + 10;
    camera.far = cameraOffset * 4;
    camera.position.sub(controls.target).setLength(cameraOffset).add(controls.target);
    controls.update();

    grid?.dispose();
    grid = addGrid(scene, dayStep, resourceStep, days.length, resources.length, hourStep);
    resourceColors = resources.map(({ color }) => {
      if (!color) return palette.scheduled;
      if (!resourcePalette.has(color)) resourcePalette.set(color, new Color(color));
      return resourcePalette.get(color);
    });
    labels.replaceChildren();
    anchors.length = 0;
    days.forEach((day, index) => {
      const priority = index === 0 || index === days.length - 1 || (index + 1) % 5 === 0;
      label(day.label, 'day', (index + 0.5) * dayStep - width / 2, 0, depth / 2 + 0.55, priority);
    });
    resources.forEach((resource, index) => label(resource.label, 'resource', width / 2 + 0.78, 0, (index + 0.5) * resourceStep - depth / 2, false, resource.color, index));
    for (let minute = 0; minute <= MINUTES_PER_DAY; minute += hourStep) {
      label(formatMatrixTime(minute), 'time', 0, minute / MINUTES_PER_DAY * TIME_HEIGHT, 0, minute % 180 === 0, undefined, minute);
    }
    anchors.sort((a, b) => Number(b.priority) - Number(a.priority));
    updateResourceLabels();
    fit();
    requestRender();
  };
  const resize = () => {
    pixelWidth = Math.max(1, viewport.clientWidth);
    pixelHeight = Math.max(1, viewport.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(pixelWidth, pixelHeight, false);
    fit();
    requestRender();
  };

  const setSearchHighlights = (gaps) => {
    hourHighlights.clear();
    resourceHighlights.clear();
    for (let index = anchors.length - 1; index >= 0; index--) {
      if (!anchors[index].endpoint) continue;
      anchors[index].element.remove();
      anchors.splice(index, 1);
    }

    const ranges = [];
    for (const { start, duration } of [...gaps].sort((a, b) => a.start - b.start)) {
      const end = start + duration;
      const last = ranges.at(-1);
      if (last && start <= last.end) last.end = Math.max(last.end, end);
      else ranges.push({ start, end });
    }
    const resourceIndices = new Set(gaps.map(({ resourceIndex }) => resourceIndex));
    const bar = (group, x, y, z, dx, dy, dz) => {
      const mesh = new Mesh(box, highlightMaterial);
      mesh.position.set(x, y, z);
      mesh.scale.set(dx, dy, dz);
      mesh.renderOrder = 2;
      group.add(mesh);
    };

    // Keep search markers locatable when their faces sit behind occupied blocks.
    const guidePositions = [];
    const edges = outline.geometry.getAttribute('position');
    for (const { key } of gaps) {
      const index = blockIndices?.get(key);
      if (index == null) continue;
      mesh.getMatrixAt(index, transform.matrix);
      for (let vertex = 0; vertex < edges.count; vertex++) {
        projected.fromBufferAttribute(edges, vertex).applyMatrix4(transform.matrix);
        guidePositions.push(...projected.toArray());
      }
    }
    gapGuides.geometry.dispose();
    gapGuides.geometry = new BufferGeometry();
    gapGuides.geometry.setAttribute('position', new Float32BufferAttribute(guidePositions, 3));
    gapGuides.visible = guidePositions.length > 0;

    for (const { start, end } of ranges) {
      const toHeight = (minute) => minute * TIME_HEIGHT / MINUTES_PER_DAY;
      bar(hourHighlights, 0, toHeight((start + end) / 2), 0, 0.12, toHeight(end - start), 0.12);
      for (const minute of [start, end]) {
        if (!anchors.some((anchor) => anchor.axis === 'time' && anchor.value === minute)) {
          label(formatMatrixTime(minute), 'time', 0, toHeight(minute), 0, true, undefined, minute, true);
        }
      }
    }
    for (const index of resourceIndices) {
      bar(resourceHighlights, width / 2, 0, (index + 0.5) * resourceStep - depth / 2, 0.13, 0.095, resourceStep * 0.92);
    }
    for (const anchor of anchors) {
      const marked = anchor.axis === 'time' ? ranges.some(({ start, end }) => anchor.value >= start && anchor.value <= end)
        : anchor.axis === 'resource' && resourceIndices.has(anchor.value);
      anchor.element.toggleAttribute('data-search-highlight', marked);
    }
    anchors.sort((a, b) => Number(b.endpoint) - Number(a.endpoint) || Number(b.priority) - Number(a.priority));
    requestRender();
  };

  const setBlocks = (items, mode, moveMs = 0) => {
    const before = new Map();
    if (moveMs && mesh) {
      blocks.forEach((block, index) => {
        mesh.getMatrixAt(index, transform.matrix);
        before.set(motionKey(block), {
          position: new Vector3().setFromMatrixPosition(transform.matrix),
          scale: new Vector3().setFromMatrixScale(transform.matrix),
        });
      });
    }
    transition = null;
    movingGuides.visible = false;
    const moves = [];
    blocks = items;
    if (colorMode !== mode) {
      colorMode = mode;
      updateResourceLabels();
    }
    blockIndices = new Map();
    if (!mesh || mesh.instanceMatrix.count < blocks.length) {
      if (mesh) {
        scene.remove(mesh);
        mesh.dispose();
      }
      mesh = new InstancedMesh(box, material, Math.max(1, blocks.length));
      scene.add(mesh);
    }
    mesh.count = blocks.length;
    blocks.forEach((block, index) => {
      const laneWidth = Math.min(1.38, dayStep * 0.77) / block.laneCount;
      const height = block.duration * TIME_HEIGHT / MINUTES_PER_DAY;
      transform.position.set(
        (block.dayIndex + 0.5) * dayStep - width / 2 + (block.lane + 0.5 - block.laneCount / 2) * laneWidth,
        block.start * TIME_HEIGHT / MINUTES_PER_DAY + height / 2,
        (block.resourceIndex + 0.5) * resourceStep - depth / 2,
      );
      transform.scale.set(laneWidth * 0.89, height, Math.min(0.88, resourceStep * 0.58));
      const previous = before.get(motionKey(block));
      if (previous && (previous.position.distanceToSquared(transform.position) > 0.000001 ||
          previous.scale.distanceToSquared(transform.scale) > 0.000001)) {
        moves.push({
          index, from: previous.position, fromScale: previous.scale,
          to: transform.position.clone(), toScale: transform.scale.clone(),
        });
        transform.position.copy(previous.position);
        transform.scale.copy(previous.scale);
      }
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
      const color = block.kind !== 'gap' && colorMode === 'resource' ? resourceColors[block.resourceIndex] : palette[block.kind];
      mesh.setColorAt(index, color || palette.scheduled);
      blockIndices.set(block.key, index);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = !moves.length;
    if (moves.length) {
      movingGuides.geometry.dispose();
      movingGuides.geometry = new BufferGeometry();
      movingGuides.geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(moves.length * guideEdges.count * 3), 3));
      movingGuides.visible = true;
      transition = { moves, start: performance.now(), duration: moveMs };
    }
    mesh.computeBoundingSphere();
    requestRender();
  };
  const updateSelection = () => {
    const index = blockIndices?.get(selectionKey);
    outline.visible = index != null;
    if (outline.visible) {
      mesh.getMatrixAt(index, transform.matrix);
      transform.matrix.decompose(outline.position, outline.quaternion, outline.scale);
      outline.scale.multiplyScalar(1.06);
      outline.material.color.set(blocks[index].kind === 'gap' ? BLOCK_TYPES.gap.color : '#f5fbff');
    }
  };
  const setSelection = (key) => {
    selectionKey = key;
    updateSelection();
    requestRender();
  };
  const zoom = (factor) => {
    camera.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, camera.zoom * factor));
    camera.updateProjectionMatrix();
    requestRender();
  };
  const onDown = (event) => {
    pressed = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null;
  };
  const onUp = (event) => {
    const origin = pressed;
    pressed = null;
    if (!origin || origin.id !== event.pointerId || !mesh || transition || Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 5) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObject(mesh)[0];
    onSelect(hit ? blocks[hit.instanceId]?.key : '');
  };
  const clearPress = () => { pressed = null; };
  const onContextLost = (event) => {
    event.preventDefault();
    onUnavailable();
  };

  controls.addEventListener('change', requestRender);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', clearPress);
  canvas.addEventListener('webglcontextlost', onContextLost);
  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  setView('week');
  resize();

  return {
    setView, setInsets, setAxes, setBlocks, setSelection, setSearchHighlights, zoom,
    dispose() {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', clearPress);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      mesh?.dispose();
      material.dispose();
      box.dispose();
      outline.geometry.dispose();
      outline.material.dispose();
      hourHighlights.clear();
      resourceHighlights.clear();
      highlightMaterial.dispose();
      gapGuides.geometry.dispose();
      gapGuides.material.dispose();
      movingGuides.geometry.dispose();
      movingGuides.material.dispose();
      grid?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      labels.replaceChildren();
    },
  };
}
