import './style.css';
import './journal/journal.css';
import './narrative/narrative.css';
import './menus/menus.css';
import '@fontsource/eb-garamond/latin-400.css';
import '@fontsource/eb-garamond/latin-500.css';
import '@fontsource/eb-garamond/latin-600.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { inspectScene } from './scene/metadata.js';
import { externalTextures } from './scene/externalTextures.js';
import { configureLighting, configureShadows } from './scene/lighting.js';
import { restoreMaterialMaps } from './scene/materials.js';
import { createPostProcessing } from './scene/postprocessing.js';
import { createCameraTransition } from './scene/cameraTransition.js';
import { captureRoomProbe } from './scene/reflections.js';
import { createInteraction } from './interaction/index.js';
import { inspectionRenderStats } from './interaction/inspection.js';
import { createPointerHints } from './interaction/pointerHints.js';
import { createPropCatalog } from './props/catalog.js';
import { readContextMessages } from './props/messages.js';
import { createPropManager } from './props/manager.js';
import { createJournal } from './journal/index.js';
import { createInvestigationSession } from './investigation/session.js';
import { createNarrative } from './narrative/index.js';
import { createMenus } from './menus/index.js';
import { attachPageLifecycle, createTelemetry } from './telemetry/client.js';
import { createInvestigationEvents } from './telemetry/investigationEvents.js';
import design from '../GAME_DESIGN.md?raw';

const status = document.querySelector('#status');
const canvas = document.querySelector('#office');
const telemetry = createTelemetry({ endpoint: import.meta.env.VITE_LOGGING_ENDPOINT });
const investigationEvents = createInvestigationEvents({ emit: telemetry.emit });
attachPageLifecycle(telemetry, window, () => investigationEvents.end());
const ERROR_NAMES = new Set([
  'Error', 'TypeError', 'SyntaxError', 'ReferenceError', 'RangeError', 'URIError', 'EvalError',
  'UnhandledRejection', 'WebGLInitializationError', 'AssetLoadingError', 'RuntimeError',
]);
function errorName(error, fallback = 'Error') {
  return ERROR_NAMES.has(error?.name) ? error.name : fallback;
}
function isExpectedCancellation(reason) {
  try {
    return reason?.name === 'AbortError' || reason?.name === 'CanceledError';
  } catch {
    return false;
  }
}
window.addEventListener('error', (event) => {
  telemetry.emitTechnical('javascript_error', { source: 'window_error', errorName: errorName(event.error) }, event.error);
});
window.addEventListener('unhandledrejection', (event) => {
  if (isExpectedCancellation(event.reason)) return;
  telemetry.emitTechnical('unhandled_rejection', {
    source: 'unhandled_rejection', errorName: errorName(event.reason, 'UnhandledRejection'),
  }, event.reason);
});

let targetTrack = null;
const OPTIONAL_CONTEXT_CHANCE = 0.5;
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
} catch (error) {
  status.textContent = 'The office could not be rendered. WebGL is unavailable.';
  status.setAttribute('role', 'alert');
  throw error;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x25272c);
const camera = new THREE.PerspectiveCamera(90, 1, 0.05, 100);
camera.position.set(0, 1.5, 0.5);
camera.lookAt(0, 1.5, -1);
const menuCamera = new THREE.PerspectiveCamera(100, 1, 0.05, 100);
menuCamera.position.set(0, 1.65, 1.35);
menuCamera.lookAt(0, 1.5, -1.2);
const cameraTransition = createCameraTransition(camera, {
  reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
});

const lightingReady = configureLighting(renderer, scene, `${import.meta.env.BASE_URL}assets/`);
const effects = createPostProcessing(renderer, scene, camera);
effects.setView(scene, menuCamera);
let interaction;
let officeReady = false;
let scenePrepared = false;
let sceneVisible = false;
let resetInvestigation = () => false;
const session = createInvestigationSession();
const actions = document.querySelector('#office-actions');
const narrative = createNarrative({
  canBegin: () => officeReady,
  onError(error) {
    telemetry.emitTechnical('runtime_failure', {
      source: 'dialogue_transition', errorName: errorName(error, 'RuntimeError'),
    }, error);
  },
  onPlay() {
    interaction?.reset();
    menus.game();
    effects.setView(scene, camera);
    return cameraTransition.start(menuCamera);
  },
  onBegin() {
    if (!officeReady) return false;
    investigationEvents.start(targetTrack, journal.snapshot());
    actions.hidden = false;
    return true;
  },
  onRetry() {
    investigationEvents.end();
    if (!resetInvestigation()) return false;
    investigationEvents.start(targetTrack, journal.snapshot());
    actions.hidden = false;
    return true;
  },
  onMenu() {
    journal.close();
    investigationEvents.end();
    if (!resetInvestigation()) return;
    menus.mainMenu();
    actions.hidden = true;
    effects.highlight(null);
    effects.setView(scene, menuCamera);
  },
});
const journal = createJournal({
  design, session,
  canOpen: () => narrative.journalAvailable && !menus.isPaused && (!interaction || interaction.canOpenJournal()),
  onOpen: () => interaction?.closeInspection(),
  onCompleted(result, evidenceStatuses, trackStatuses) {
    actions.hidden = true;
    const outcome = result === 'success' ? 'correct' : 'incorrect';
    investigationEvents.complete({ result: outcome, selectedTrack: session.selected, evidenceStatuses, trackStatuses });
    if (result === 'success') narrative.conclude(); else narrative.fail();
  },
  onEvidenceChange({ clue, status, evidenceStatuses, selectedTrack, trackStatuses }) {
    investigationEvents.updateState({ evidenceStatuses, selectedTrack, trackStatuses });
    telemetry.emit('evidence_updated', { clue, targetTrack, status, evidenceStatuses, selectedTrack, trackStatuses });
  },
  onTrackSelected({ selectedTrack, evidenceStatuses, trackStatuses }) {
    investigationEvents.updateState({ evidenceStatuses, selectedTrack, trackStatuses });
    telemetry.emit('track_selection_updated', { selectedTrack, targetTrack, evidenceStatuses, trackStatuses });
  },
});
const menus = createMenus({
  canPause: () => narrative.investigationActive && !session.completed && (!interaction || interaction.canOpenJournal()),
  canPauseFromKeyboard: () => !interaction?.isInspecting,
  onPause() {
    interaction?.closeInspection();
    journal.close();
  },
  onRestart() {
    investigationEvents.end();
    if (!resetInvestigation()) return false;
    investigationEvents.start(targetTrack, journal.snapshot());
    narrative.resumeInvestigation();
    return true;
  },
  onMenu: () => narrative.mainMenu(),
  onAbout: () => narrative.about(),
});
menus.bindPlay(() => { if (officeReady) narrative.play(); });
createPointerHints({ canLook: () => narrative.investigationActive && !menus.isPaused && !session.completed });

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  menuCamera.aspect = width / height;
  menuCamera.updateProjectionMatrix();
  effects.composer.setSize(width, height);
  interaction?.resize(camera.aspect);
}
window.addEventListener('resize', resize);
resize();
let previousTime = performance.now();
const profiling = import.meta.env.DEV && new URLSearchParams(window.location.search).has('profile');
const frameTimes = [];
let renderTime = 0;
if (profiling) {
  renderer.info.autoReset = false;
  window.officeProfile = {
    targets: () => interaction?.targetPoints() ?? [],
    snapshot() {
      let nodes = 0;
      const geometries = new Set();
      scene.traverse((object) => {
        nodes++;
        if (object.geometry) geometries.add(object.geometry);
      });
      const sorted = [...frameTimes].sort((a, b) => a - b);
      return {
        phase: narrative.phase, paused: menus.isPaused, inspecting: interaction?.isInspecting ?? false,
        nodes, sceneGeometries: geometries.size, memory: { ...renderer.info.memory }, render: { ...renderer.info.render },
        inspection: inspectionRenderStats(), camera: camera.quaternion.toArray(),
        cameraPosition: camera.position.toArray(), cameraFov: camera.fov,
        cameraTransition: cameraTransition.isActive, cameraTransitionProgress: cameraTransition.progress, renderTime,
        frameMedian: sorted[Math.floor(sorted.length / 2)] ?? null,
        frameP95: sorted[Math.floor(sorted.length * 0.95)] ?? null,
      };
    },
  };
}
renderer.setAnimationLoop((time) => {
  if (profiling) {
    frameTimes.push(time - previousTime);
    if (frameTimes.length > 180) frameTimes.shift();
    renderer.info.reset();
  }
  const delta = Math.max((time - previousTime) / 1000, 0);
  previousTime = time;
  if (!scenePrepared) return;
  interaction?.update(delta);
  cameraTransition.update(delta);
  try {
    const renderStart = profiling ? performance.now() : 0;
    effects.composer.render();
    if (profiling) renderTime = performance.now() - renderStart;
  } catch (error) {
    telemetry.emitTechnical('runtime_failure', { source: 'render_loop', errorName: errorName(error, 'RuntimeError') }, error);
    scenePrepared = false;
    document.body.classList.remove('scene-ready');
    document.querySelector('#main-menu').hidden = true;
    status.textContent = 'The office could not be rendered. Reload to try again.';
    status.hidden = false;
    status.setAttribute('role', 'alert');
    console.error(error);
    return;
  }
  if (!sceneVisible) {
    sceneVisible = true;
    document.body.classList.add('scene-ready');
    canvas.style.visibility = 'visible';
    status.hidden = true;
    menus.ready(true);
    menus.mainMenu();
  }
});

const assetUrl = `${import.meta.env.BASE_URL}assets/game.glb`;
const loadErrors = [];
const loadingManager = new THREE.LoadingManager();
loadingManager.onError = (url) => {
  loadErrors.push(url);
  const asset = url.split(/[?#]/, 1)[0].split('/').pop()?.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 96) || 'unknown-asset';
  telemetry.emit('asset_load_failure', { asset });
};
new GLTFLoader(loadingManager).register(externalTextures(assetUrl)).loadAsync(assetUrl).then(async (gltf) => {
  if (loadErrors.length) throw new Error('Office assets could not be loaded: ' + loadErrors.join(', '));
  const inspection = inspectScene(gltf.scene);
  const catalog = createPropCatalog(inspection, readContextMessages(design));
  // The exported prop meshes are templates stored above the office.
  for (const prop of inspection.props.values()) prop.visible = false;
  for (const variant of inspection.variants) variant.object.visible = false;
  // The exported Human mesh sits at the camera position and obstructs the room.
  const human = gltf.scene.getObjectByName('Human');
  if (human) human.visible = false;
  gltf.scene.traverse((object) => {
    if (object.isLight || object.isCamera) object.visible = false;
  });
  configureShadows(gltf.scene);
  const materialsReady = restoreMaterialMaps(gltf.scene, `${import.meta.env.BASE_URL}assets/`);
  scene.add(gltf.scene);
  renderer.shadowMap.needsUpdate = true;
  const [hasSky] = await Promise.all([lightingReady, materialsReady]);
  if (!hasSky) throw new Error('The office environment lighting could not be loaded.');
  if (hasSky) {
    try {
      captureRoomProbe(renderer, scene);
    } catch (error) {
      console.warn('Room probe unavailable; keeping sky lighting', error);
    }
  }
  interaction = createInteraction({
    root: gltf.scene, props: inspection.props, camera, canvas, scene, effects,
    isJournalOpen: () => journal.isOpen,
    onInspect: () => journal.close(),
    isInteractionBlocked: () => journal.isOpen || session.completed || !narrative.investigationActive || menus.isPaused,
  });
  function startInvestigations(optionalChance) {
    const manager = createPropManager(gltf.scene, catalog, { optionalChance });
    function reset() {
      try {
        const investigation = manager.reset();
        targetTrack = investigation.targetTrack;
        session.start(investigation.targetTrack);
        journal.resetEvidence();
        interaction.reset();
        interaction.refreshTargets();
        renderer.shadowMap.needsUpdate = true;
        if (sceneVisible) status.hidden = true;
        return true;
      } catch (error) {
        telemetry.emitTechnical('runtime_failure', { source: 'investigation_setup', errorName: errorName(error, 'RuntimeError') }, error);
        console.error('Investigation could not be generated', error);
        status.textContent = 'The investigation could not be generated. Check the console for details.';
        status.hidden = false;
        return false;
      }
    }
    resetInvestigation = reset;
    officeReady = reset();
    if (!officeReady) narrative.failLoading();
    if (!officeReady) throw new Error('The investigation could not be initialized.');
    narrative.refresh();
  }
  startInvestigations(OPTIONAL_CONTEXT_CHANCE);
  scenePrepared = true;
  if (import.meta.env.DEV) {
    const report = {
      props: [...inspection.props.values()].map((object) => ({
        name: object.userData.name, ...object.userData,
        groups: inspection.locatorsFor(object).map((group) => group.length),
      })),
      groups: Object.fromEntries([...inspection.groups].map(([name, nodes]) => [name, nodes.length])),
      variants: inspection.variants.map(({ object, parent }) => ({
        name: object.userData.name, variant: object.userData.variant, parent: parent?.userData.name ?? null,
      })),
      warnings: inspection.warnings,
    };
    console.info('GLB inspection ' + JSON.stringify(report));
  }
}).catch((error) => {
  telemetry.emitTechnical('runtime_failure', { source: 'scene_loading', errorName: errorName(error, 'RuntimeError') }, error);
  console.error(error);
  status.textContent = 'The office could not be initialized. Check the console for details.';
  status.hidden = false;
  status.setAttribute('role', 'alert');
  narrative.failLoading();
});
