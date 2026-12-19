import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { addBlenderColorOutput } from './blenderColor.js';

export function createPostProcessing(renderer, scene, camera) {
  const size = renderer.getSize(new THREE.Vector2());
  const mobile = window.matchMedia('(pointer: coarse)').matches;
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: mobile ? Math.min(2, renderer.capabilities.maxSamples) : 0,
  });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const ao = new GTAOPass(scene, camera, size.x, size.y, undefined, {
    radius: 0.35,
    thickness: 0.25,
    distanceFallOff: 1,
    scale: 1.4,
  });
  // Keep the effect local and subtle around thin shelf supports and edges.
  ao.blendIntensity = 0.8;
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('view') === 'ao') {
    ao.output = GTAOPass.OUTPUT.Denoise;
  }
  composer.addPass(ao);
  const outline = new OutlinePass(size, scene, camera);
  outline.visibleEdgeColor.set(0xffcc83);
  // Thin clues can intersect desktop surfaces. Keep their occluded edges
  // faintly visible after a visible surface has been targeted.
  outline.hiddenEdgeColor.set(0xffcc83).multiplyScalar(0.35);
  outline.edgeStrength = 2.5;
  outline.edgeThickness = 1;
  outline.enabled = false;
  composer.addPass(outline);
  // SMAA also smooths shader edges. Use lighter multisampling on touch devices.
  if (!mobile) composer.addPass(new SMAAPass());
  addBlenderColorOutput(composer);
  return {
    composer,
    highlight(object) {
      outline.selectedObjects = object ? [object] : [];
      outline.enabled = Boolean(object);
    },
    setView(nextScene, nextCamera) {
      renderPass.scene = ao.scene = outline.renderScene = nextScene;
      renderPass.camera = ao.camera = outline.renderCamera = nextCamera;
    },
  };
}
