/*
 * Titan Motion System
 * A small Web Animations API tween engine inspired by Roblox TweenService:
 * every tween has duration, easing, delay, repeat and direction, while
 * IntersectionObserver and Page Visibility pause off-screen work.
 */
class TweenService {
  constructor() {
    this.scenes = new Map();
    this.documentVisible = document.visibilityState === 'visible';
    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const record = this.scenes.get(entry.target);
        if (!record) continue;
        record.visible = entry.isIntersecting && entry.intersectionRatio > 0.04;
        this.sync(entry.target, record);
      }
    }, { threshold: [0, 0.04, 0.12, 0.35], rootMargin: '110px 0px 110px 0px' });
  }

  watch(scene) {
    if (!this.scenes.has(scene)) this.scenes.set(scene, { visible: false, animations: [] });
    this.observer.observe(scene);
  }

  tween(scene, target, keyframes, options = {}) {
    if (!scene || !target || typeof target.animate !== 'function') return null;
    this.watch(scene);
    const animation = target.animate(keyframes, {
      duration: options.duration ?? 6800,
      delay: options.delay ?? 0,
      easing: options.easing ?? 'cubic-bezier(.42, 0, .58, 1)',
      iterations: Infinity,
      direction: 'alternate',
      fill: 'both'
    });
    animation.pause();
    this.scenes.get(scene).animations.push(animation);
    this.sync(scene, this.scenes.get(scene));
    return animation;
  }

  sync(scene, record) {
    const shouldPlay = record.visible && this.documentVisible;
    for (const animation of record.animations) {
      if (shouldPlay && animation.playState !== 'running') animation.play();
      if (!shouldPlay && animation.playState === 'running') animation.pause();
    }
  }

  setDocumentVisible(visible) {
    this.documentVisible = visible;
    for (const [scene, record] of this.scenes) this.sync(scene, record);
  }

  destroy() {
    this.observer.disconnect();
    for (const record of this.scenes.values()) {
      for (const animation of record.animations) animation.cancel();
    }
    this.scenes.clear();
  }
}

const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
let tweenService = null;

function buildTitanTweens() {
  if (tweenService) tweenService.destroy();
  tweenService = null;
  if (motionPreference.matches || !('IntersectionObserver' in window) || !Element.prototype.animate) {
    document.documentElement.classList.remove('titan-motion-ready');
    return;
  }

  const service = new TweenService();
  tweenService = service;
  document.documentElement.classList.add('titan-motion-ready');

  document.querySelectorAll('.intro-art.motion-scene').forEach((scene) => {
    service.tween(scene, scene, [
      { transform: 'translate3d(0, 0, 0) rotate(-.15deg)' },
      { transform: 'translate3d(0, -7px, 0) rotate(.25deg)' }
    ], { duration: 8200, easing: 'cubic-bezier(.45, 0, .55, 1)' });

    scene.querySelectorAll('.intro-art-label').forEach((label, index) => {
      service.tween(scene, label, [
        { opacity: .58, transform: 'translate3d(0, 4px, 0)' },
        { opacity: 1, transform: 'translate3d(0, -3px, 0)' }
      ], { duration: 5200, delay: index * 640, easing: 'ease-in-out' });
    });
  });

  document.querySelectorAll('.hero-photo.motion-scene').forEach((scene) => {
    service.tween(scene, scene, [
      { transform: 'translate3d(0, 0, 0) scale(1)' },
      { transform: 'translate3d(0, -6px, 0) scale(1.009)' }
    ], { duration: 7600, easing: 'cubic-bezier(.42, 0, .58, 1)' });

    const live = scene.querySelector('.hero-photo-live');
    if (live) service.tween(scene, live, [
      { opacity: .62, transform: 'translate3d(0, 2px, 0)' },
      { opacity: 1, transform: 'translate3d(0, -2px, 0)' }
    ], { duration: 2600, easing: 'ease-in-out' });
  });

  document.querySelectorAll('.capability-photo.motion-scene').forEach((scene, index) => {
    service.tween(scene, scene, [
      { transform: 'translate3d(0, 0, 0) scale(1)' },
      { transform: 'translate3d(0, -4px, 0) scale(1.008)' }
    ], { duration: 6900 + index * 430, delay: index * 260, easing: 'ease-in-out' });

    const caption = scene.querySelector('figcaption');
    if (caption) service.tween(scene, caption, [
      { opacity: .82, transform: 'translate3d(0, 2px, 0)' },
      { opacity: 1, transform: 'translate3d(0, -3px, 0)' }
    ], { duration: 4700, delay: index * 180, easing: 'ease-in-out' });
  });

  document.querySelectorAll('.workflow-list.motion-scene').forEach((scene) => {
    scene.querySelectorAll('.workflow-number').forEach((number, index) => {
      service.tween(scene, number, [
        { opacity: .56, transform: 'translate3d(0, 2px, 0) scale(.96)' },
        { opacity: 1, transform: 'translate3d(0, -4px, 0) scale(1.04)' }
      ], { duration: 3400, delay: index * 420, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    });
  });
}

document.addEventListener('visibilitychange', () => {
  tweenService?.setDocumentVisible(document.visibilityState === 'visible');
});

if (motionPreference.addEventListener) motionPreference.addEventListener('change', buildTitanTweens);
else motionPreference.addListener(buildTitanTweens);

buildTitanTweens();
