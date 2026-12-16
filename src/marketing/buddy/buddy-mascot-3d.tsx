"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { BuddyMascot } from "./buddy-mascot";
import type { BuddyAnimationState } from "./buddy-types";

type BuddyMascot3DProps = {
  state: BuddyAnimationState;
  size?: number;
  interactive?: boolean;
  className?: string;
};

function readIsDarkTheme(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function BuddyMascot3D({
  state,
  size = 92,
  interactive = true,
  className = "",
}: BuddyMascot3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<BuddyAnimationState>(state);
  const jumpTriggerRef = useRef<number>(0);
  const spinTriggerRef = useRef<number>(0);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; lastX: number; yawOffset: number }>({
    active: false,
    lastX: 0,
    yawOffset: 0,
  });
  const [webglFailed, setWebglFailed] = useState(false);

  // Sync latest state & trigger jump/spin on state transitions
  useEffect(() => {
    const prev = stateRef.current;
    stateRef.current = state;
    if (state === "greeting" && prev !== "greeting") {
      jumpTriggerRef.current = performance.now();
    } else if (state === "happy" && prev !== "happy") {
      jumpTriggerRef.current = performance.now();
      spinTriggerRef.current = performance.now();
    }
  }, [state]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(size, size);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, 0.28, 4.35);
    camera.lookAt(0, 0.08, 0);

    // Lighting — tuned for both Light & Dark themes
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x8fc0ea, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
    keyLight.position.set(2.4, 3.6, 3.4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7eb9ec, 1.0);
    rimLight.position.set(-2.6, 1.4, -2.0);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xc2e1ff, 0.65);
    fillLight.position.set(0, -1.8, 2.2);
    scene.add(fillLight);

    // Theme-aware lighting adjustment
    const applyThemeLighting = () => {
      const dark = readIsDarkTheme();
      hemiLight.intensity = dark ? 1.15 : 1.45;
      keyLight.intensity = dark ? 1.3 : 1.55;
      rimLight.intensity = dark ? 1.45 : 0.85;
      rimLight.color.setHex(dark ? 0x9bcfff : 0x7eb9ec);
    };
    applyThemeLighting();

    const themeObserver = new MutationObserver(applyThemeLighting);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    // Materials matching the reference ice-blue & white yeti palette
    const mainMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7fb,
      roughness: 0.52,
      metalness: 0.04,
    });
    const secondMat = new THREE.MeshStandardMaterial({
      color: 0xc2e1ff,
      roughness: 0.48,
      metalness: 0.06,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x7eb9ec,
      roughness: 0.36,
      metalness: 0.12,
    });
    const clothMat = new THREE.MeshStandardMaterial({
      color: 0x8fc0ea,
      roughness: 0.62,
      metalness: 0.04,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0x0e1a2b,
      roughness: 0.14,
      metalness: 0.2,
    });
    const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pupilGlowMat = new THREE.MeshBasicMaterial({ color: 0x9bcfff });
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0b1523,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });

    // Ground shadow
    const shadowGeo = new THREE.CircleGeometry(0.66, 28);
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.set(0, -0.96, 0);
    scene.add(shadowMesh);

    // Character root
    const buddyRoot = new THREE.Group();
    scene.add(buddyRoot);

    // Chubby body
    const bodyGroup = new THREE.Group();
    buddyRoot.add(bodyGroup);

    const torsoGeo = new THREE.SphereGeometry(0.66, 28, 24);
    const torso = new THREE.Mesh(torsoGeo, mainMat);
    torso.scale.set(1.06, 0.92, 0.96);
    torso.position.set(0, -0.34, 0);
    bodyGroup.add(torso);

    const bellyGeo = new THREE.SphereGeometry(0.46, 24, 20);
    const belly = new THREE.Mesh(bellyGeo, secondMat);
    belly.scale.set(0.95, 0.88, 0.62);
    belly.position.set(0, -0.36, 0.34);
    bodyGroup.add(belly);

    // Cozy neck scarf (cloth: '#8fc0ea')
    const scarfGeo = new THREE.TorusGeometry(0.48, 0.11, 16, 32);
    const scarf = new THREE.Mesh(scarfGeo, clothMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 0.06, 0.02);
    bodyGroup.add(scarf);

    const scarfTailGeo = new THREE.CapsuleGeometry(0.085, 0.22, 8, 12);
    const scarfTail = new THREE.Mesh(scarfTailGeo, accentMat);
    scarfTail.position.set(0.32, -0.08, 0.4);
    scarfTail.rotation.set(0.25, 0, -0.35);
    bodyGroup.add(scarfTail);

    // Stubby feet
    const footGeo = new THREE.SphereGeometry(0.18, 18, 14);
    const leftFoot = new THREE.Mesh(footGeo, secondMat);
    leftFoot.scale.set(1.05, 0.72, 1.3);
    leftFoot.position.set(-0.28, -0.84, 0.14);
    bodyGroup.add(leftFoot);

    const rightFoot = new THREE.Mesh(footGeo, secondMat);
    rightFoot.scale.set(1.05, 0.72, 1.3);
    rightFoot.position.set(0.28, -0.84, 0.14);
    bodyGroup.add(rightFoot);

    // Stubby arms (pivoted at shoulders)
    const armGeo = new THREE.CapsuleGeometry(0.145, 0.26, 10, 16);
    const leftArmGroup = new THREE.Group();
    leftArmGroup.position.set(-0.66, -0.18, 0.04);
    const leftArmMesh = new THREE.Mesh(armGeo, mainMat);
    leftArmMesh.position.set(-0.04, -0.16, 0);
    leftArmGroup.add(leftArmMesh);
    const leftPaw = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), secondMat);
    leftPaw.position.set(-0.04, -0.32, 0.02);
    leftArmGroup.add(leftPaw);
    bodyGroup.add(leftArmGroup);

    const rightArmGroup = new THREE.Group();
    rightArmGroup.position.set(0.66, -0.18, 0.04);
    const rightArmMesh = new THREE.Mesh(armGeo, mainMat);
    rightArmMesh.position.set(0.04, -0.16, 0);
    rightArmGroup.add(rightArmMesh);
    const rightPaw = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), secondMat);
    rightPaw.position.set(0.04, -0.32, 0.02);
    rightArmGroup.add(rightPaw);
    bodyGroup.add(rightArmGroup);

    // Big cute rounded head (headSize: 90, fluff: 118)
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.5, 0.02);
    buddyRoot.add(headGroup);

    const headGeo = new THREE.SphereGeometry(0.64, 32, 26);
    const headMesh = new THREE.Mesh(headGeo, mainMat);
    headMesh.scale.set(1.12, 0.96, 1.0);
    headGroup.add(headMesh);

    // Cute soft ears / beanie-hat tufts
    const earGeo = new THREE.SphereGeometry(0.18, 18, 14);
    const leftEar = new THREE.Mesh(earGeo, secondMat);
    leftEar.scale.set(0.95, 1.1, 0.75);
    leftEar.position.set(-0.62, 0.34, -0.02);
    headGroup.add(leftEar);

    const rightEar = new THREE.Mesh(earGeo, secondMat);
    rightEar.scale.set(0.95, 1.1, 0.75);
    rightEar.position.set(0.62, 0.34, -0.02);
    headGroup.add(rightEar);

    // Soft ice-blue knit cap / tuft on top (hat: 6 feel)
    const capGeo = new THREE.SphereGeometry(0.56, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.48);
    const capMesh = new THREE.Mesh(capGeo, secondMat);
    capMesh.position.set(0, 0.14, -0.02);
    capMesh.scale.set(1.1, 0.95, 1.0);
    headGroup.add(capMesh);

    const pomGeo = new THREE.SphereGeometry(0.15, 16, 14);
    const pomMesh = new THREE.Mesh(pomGeo, accentMat);
    pomMesh.position.set(0, 0.68, -0.04);
    headGroup.add(pomMesh);

    // Cute face eyes + catchlights
    const makeEye = (x: number) => {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(x, 0.02, 0.58);

      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), eyeMat);
      orb.scale.set(1, 1.12, 0.65);
      eyeGroup.add(orb);

      const catchMain = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), catchlightMat);
      catchMain.position.set(-0.035, 0.042, 0.068);
      eyeGroup.add(catchMain);

      const catchSub = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), pupilGlowMat);
      catchSub.position.set(0.032, -0.032, 0.068);
      eyeGroup.add(catchSub);

      headGroup.add(eyeGroup);
      return eyeGroup;
    };

    const leftEye = makeEye(-0.23);
    const rightEye = makeEye(0.23);

    // Cute tiny smile
    const smileGeo = new THREE.TorusGeometry(0.075, 0.018, 10, 20, Math.PI);
    const smileMesh = new THREE.Mesh(smileGeo, eyeMat);
    smileMesh.rotation.z = Math.PI;
    smileMesh.position.set(0, -0.14, 0.61);
    headGroup.add(smileMesh);

    // Pointer & drag interaction
    const onWindowPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const nx = THREE.MathUtils.clamp((e.clientX - cx) / 380, -1, 1);
      const ny = THREE.MathUtils.clamp((e.clientY - cy) / 380, -1, 1);
      pointerRef.current = { x: nx, y: ny };

      if (dragRef.current.active) {
        const dx = e.clientX - dragRef.current.lastX;
        dragRef.current.lastX = e.clientX;
        dragRef.current.yawOffset += dx * 0.018;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!interactive) return;
      dragRef.current.active = true;
      dragRef.current.lastX = e.clientX;
      jumpTriggerRef.current = performance.now();
    };

    const onPointerEnter = () => {
      if (!interactive || jumpTriggerRef.current > 0) return;
      jumpTriggerRef.current = performance.now();
    };

    const onWindowPointerUp = () => {
      dragRef.current.active = false;
    };

    if (interactive) {
      window.addEventListener("pointermove", onWindowPointerMove, { passive: true });
      window.addEventListener("pointerup", onWindowPointerUp);
      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      renderer.domElement.addEventListener("pointerenter", onPointerEnter);
    }

    // Animation loop
    let rafId = 0;
    let blinkNext = performance.now() + 2600;
    let blinkStart = -1;
    const reduceMotion = readReducedMotion();

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame);
      const t = now * 0.001;
      const curState = stateRef.current;

      // Natural blinking
      if (!reduceMotion && curState !== "sleeping") {
        if (blinkStart < 0 && now >= blinkNext) {
          blinkStart = now;
        }
        let eyeScaleY = 1;
        if (blinkStart >= 0) {
          const dt = now - blinkStart;
          if (dt < 160) {
            eyeScaleY = 1 - 0.9 * Math.sin((dt / 160) * Math.PI);
          } else {
            blinkStart = -1;
            blinkNext = now + 2600 + Math.random() * 2200;
          }
        }
        leftEye.scale.y = eyeScaleY;
        rightEye.scale.y = eyeScaleY;
      } else if (curState === "sleeping") {
        leftEye.scale.y = 0.14;
        rightEye.scale.y = 0.14;
      } else {
        leftEye.scale.y = 1;
        rightEye.scale.y = 1;
      }

      // Jump physics
      let jumpY = 0;
      let squashY = 1;
      let squashXZ = 1;
      if (!reduceMotion && jumpTriggerRef.current > 0) {
        const jElapsed = (now - jumpTriggerRef.current) / 520;
        if (jElapsed < 1) {
          jumpY = Math.sin(jElapsed * Math.PI) * 0.38;
          const stretch = Math.sin(jElapsed * Math.PI * 2) * 0.08;
          squashY = 1 + stretch;
          squashXZ = 1 - stretch * 0.5;
        } else {
          jumpTriggerRef.current = 0;
        }
      }

      // Celebratory 360 spin
      let spinAngle = 0;
      if (!reduceMotion && spinTriggerRef.current > 0) {
        const sElapsed = (now - spinTriggerRef.current) / 620;
        if (sElapsed < 1) {
          spinAngle = sElapsed * Math.PI * 2;
        } else {
          spinTriggerRef.current = 0;
        }
      }

      // Smoothly decay manual drag yaw back toward 0 when released
      if (!dragRef.current.active) {
        dragRef.current.yawOffset *= 0.94;
      }

      // Idle float & state poses
      const floatY = reduceMotion ? 0 : Math.sin(t * 2.1) * 0.055;
      buddyRoot.position.y = floatY + jumpY;
      buddyRoot.scale.set(squashXZ, squashY, squashXZ);

      // Ground shadow reacts to height
      const heightFactor = Math.max(0.55, 1 - (floatY + jumpY) * 0.7);
      shadowMesh.scale.setScalar(heightFactor);
      shadowMat.opacity = (readIsDarkTheme() ? 0.28 : 0.14) * heightFactor;

      // Rotation toward pointer + state expression
      const targetYaw =
        pointerRef.current.x * 0.42 +
        dragRef.current.yawOffset +
        spinAngle +
        (curState === "error" && !reduceMotion ? Math.sin(t * 16) * 0.18 : 0);

      buddyRoot.rotation.y += (targetYaw - buddyRoot.rotation.y) * 0.12;

      const targetHeadPitch =
        curState === "sleeping"
          ? 0.24
          : curState === "thinking"
            ? -0.14
            : pointerRef.current.y * 0.18;
      headGroup.rotation.x += (targetHeadPitch - headGroup.rotation.x) * 0.12;

      const targetHeadTilt =
        curState === "curious"
          ? 0.22
          : curState === "greeting"
            ? -0.12
            : curState === "sleeping"
              ? 0.12
              : 0;
      headGroup.rotation.z += (targetHeadTilt - headGroup.rotation.z) * 0.12;

      // Arms
      if (curState === "greeting" && !reduceMotion) {
        rightArmGroup.rotation.z = 2.1 + Math.sin(t * 10) * 0.35;
        leftArmGroup.rotation.z = -0.25;
      } else if (curState === "happy" && !reduceMotion) {
        rightArmGroup.rotation.z = 1.65 + Math.sin(t * 8) * 0.2;
        leftArmGroup.rotation.z = -1.65 - Math.sin(t * 8) * 0.2;
      } else if (curState === "thinking" && !reduceMotion) {
        rightArmGroup.rotation.z = 0.65;
        leftArmGroup.rotation.z = -0.2;
      } else {
        const idleWave = reduceMotion ? 0 : Math.sin(t * 2.1) * 0.06;
        rightArmGroup.rotation.z = 0.22 + idleWave;
        leftArmGroup.rotation.z = -0.22 - idleWave;
      }

      // Mouth talking animation when responding
      if (curState === "responding" && !reduceMotion) {
        smileMesh.scale.y = 1 + Math.abs(Math.sin(t * 12)) * 0.9;
      } else {
        smileMesh.scale.y = 1;
      }

      // Feet kick slightly during jump
      leftFoot.rotation.x = jumpY > 0.05 ? 0.35 : 0;
      rightFoot.rotation.x = jumpY > 0.05 ? -0.25 : 0;

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      themeObserver.disconnect();
      if (interactive) {
        window.removeEventListener("pointermove", onWindowPointerMove);
        window.removeEventListener("pointerup", onWindowPointerUp);
        renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        renderer.domElement.removeEventListener("pointerenter", onPointerEnter);
      }
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      mainMat.dispose();
      secondMat.dispose();
      accentMat.dispose();
      clothMat.dispose();
      eyeMat.dispose();
      catchlightMat.dispose();
      pupilGlowMat.dispose();
      shadowMat.dispose();
      renderer.dispose();
    };
  }, [interactive, size]);

  if (webglFailed) {
    return <BuddyMascot state={state} size="lg" className={className} />;
  }

  return (
    <div
      className={`buddy-mascot-3d ${className}`.trim()}
      data-buddy-state={state}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <div
        ref={containerRef}
        className="buddy-mascot-3d-canvas"
        style={{ width: size, height: size }}
      />
      {state === "sleeping" && (
        <span className="buddy-sleep-zzz" aria-hidden="true">
          <span className="buddy-sleep-z1">z</span>
          <span className="buddy-sleep-z2">z</span>
          <span className="buddy-sleep-z3">Z</span>
        </span>
      )}
    </div>
  );
}

export default BuddyMascot3D;
