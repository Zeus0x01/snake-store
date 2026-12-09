'use client';

import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Center, ContactShadows, useGLTF } from '@react-three/drei';
import * as THREE from 'three';

type Props = {
  activeIndex: number;
  visible: boolean;
  hero: boolean;
  onReady: () => void;
  onError: () => void;
};

class ModelBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('Feed model failed', error);
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  return reduced;
}

function Model({
  activeIndex,
  hero,
  onReady,
}: {
  activeIndex: number;
  hero: boolean;
  onReady: () => void;
}) {
  const { scene } = useGLTF('/models/viper.glb', false, true);
  const outer = useRef<THREE.Group>(null);
  const spinner = useRef<THREE.Group>(null);
  const auto = useRef(0);
  const drag = useRef(0);
  const resetFrom = useRef(0);
  const resetT = useRef(1);
  const reduced = useReducedMotion();
  const { size } = useThree();

  const materials = useMemo(() => {
    const list: THREE.MeshStandardMaterial[] = [];
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const items = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const item of items) {
        const material = item as THREE.MeshStandardMaterial;
        if (!material) continue;
        material.side = THREE.DoubleSide;
        material.envMapIntensity = 0.65;
        material.roughness = Math.min(1, material.roughness ?? 0.8);
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
          const texture = material[key];
          if (texture) texture.anisotropy = 4;
        }
        list.push(material);
      }
    });
    // Recolor the gold trim/cuff/hem regions of the shared atlas to deep navy.
    const sharedMap = list.find((m) => m.map)?.map;
    const img = sharedMap?.image as HTMLImageElement | undefined;
    if (img && img.width > 0) {
      try {
        const cvs = document.createElement('canvas');
        cvs.width = img.width;
        cvs.height = img.height;
        const ctx = cvs.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const data = ctx.getImageData(0, 0, cvs.width, cvs.height);
          const px = data.data;
          for (let i = 0; i < px.length; i += 4) {
            const r = px[i];
            const g = px[i + 1];
            const b = px[i + 2];
            if (r > 140 && g > 90 && b < 130 && r > b + 45) {
              const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
              const k = 0.35 + 0.85 * lum;
              px[i] = Math.min(255, 26 * k);
              px[i + 1] = Math.min(255, 44 * k);
              px[i + 2] = Math.min(255, 72 * k);
            }
          }
          ctx.putImageData(data, 0, 0);
          const tex = new THREE.CanvasTexture(cvs);
          tex.colorSpace = sharedMap!.colorSpace;
          tex.wrapS = sharedMap!.wrapS;
          tex.wrapT = sharedMap!.wrapT;
          tex.flipY = sharedMap!.flipY;
          tex.anisotropy = 4;
          for (const m of list) {
            if (m.map) m.map = tex;
          }
        }
      } catch {
        // keep the original texture
      }
    }
    return list;
  }, [scene]);

  const targetColor = useMemo(() => new THREE.Color('#ffffff'), []);

  const height = useMemo(() => {
    const box = new THREE.Box3().setFromObject(scene);
    return box.getSize(new THREE.Vector3()).y || 1;
  }, [scene]);

  const desktop = size.width >= 900;
  const factor = desktop ? 1.08 : hero ? 0.56 : 0.62;
  const targetScale = (2.42 / height) * factor;
  const scaleRef = useRef(targetScale);
  const offsetX = hero ? 0 : desktop ? (activeIndex % 2 === 0 ? 0.95 : -1.25) : 0;
  const offsetY = desktop ? 0.04 : hero ? 0.85 : 0.55;

  useEffect(() => {
    onReady();
  }, [onReady]);

  useEffect(() => {
    const current = spinner.current?.rotation.y ?? 0;
    resetFrom.current = Math.atan2(Math.sin(current), Math.cos(current));
    resetT.current = 0;
    auto.current = 0;
    drag.current = 0;
  }, [activeIndex]);

  useEffect(() => {
    const onSpin = (event: Event) => {
      const detail = (event as CustomEvent<{ dx?: number }>).detail;
      if (typeof detail?.dx === 'number') drag.current += detail.dx * 0.0055;
    };
    const onReset = () => {
      const current = spinner.current?.rotation.y ?? 0;
      resetFrom.current = Math.atan2(Math.sin(current), Math.cos(current));
      resetT.current = 0;
      auto.current = 0;
      drag.current = 0;
    };
    window.addEventListener('snake:spin', onSpin);
    window.addEventListener('snake:spin-reset', onReset);
    return () => {
      window.removeEventListener('snake:spin', onSpin);
      window.removeEventListener('snake:spin-reset', onReset);
    };
  }, []);

  useFrame((_, delta) => {
    const step = Math.min(1, delta * 2.4);

    if (outer.current) {
      outer.current.position.x += (offsetX - outer.current.position.x) * step;
      outer.current.position.y += (offsetY - outer.current.position.y) * step;
    }

    if (spinner.current) {
      if (!reduced) auto.current += delta * 0.22;
      const sway = reduced ? 0 : Math.sin(auto.current) * 0.24;
      let angle = sway + drag.current;
      if (resetT.current < 1) {
        resetT.current = Math.min(1, resetT.current + delta / 0.55);
        const t = resetT.current;
        const ease = t * t * (3 - 2 * t);
        angle += resetFrom.current * (1 - ease);
      }
      spinner.current.rotation.y = angle;
      scaleRef.current += (targetScale - scaleRef.current) * Math.min(1, delta * 2.6);
      spinner.current.scale.setScalar(scaleRef.current);
    }

    for (const material of materials) {
      material.color.lerp(targetColor, Math.min(1, delta * 4));
    }
  });

  return (
    <group ref={outer} position={[offsetX, offsetY, 0]}>
      <Center>
        <group ref={spinner} scale={targetScale}>
          <primitive object={scene} />
        </group>
      </Center>
      <ContactShadows
        position={[0, -1.22 * factor, 0]}
        opacity={0.18}
        scale={4.5}
        blur={2.5}
        far={4}
        resolution={256}
        frames={1}
      />
    </group>
  );
}

export default function FeedScene({ activeIndex, visible, hero, onReady, onError }: Props) {
  return (
    <Canvas
      className="feed-canvas-inner"
      frameloop={visible ? 'always' : 'never'}
      dpr={[1, 1.5]}
      camera={{ position: [0, 0, 6.8], fov: 32, near: 0.1, far: 30 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.12;
        gl.outputColorSpace = THREE.SRGBColorSpace;
      }}
    >
      <ambientLight intensity={0.85} />
      <directionalLight position={[3, 5, 5]} intensity={2} color="#F4F0E8" />
      <directionalLight position={[-4, 1.5, 3]} intensity={1.05} color="#B9B2A4" />
      <directionalLight position={[0, 2.8, -5]} intensity={2.5} color="#F4F0E8" />
      <directionalLight position={[-3, 1.2, -2]} intensity={1.1} color="#F4F0E8" />

      <Suspense fallback={null}>
        <ModelBoundary onError={onError}>
          <Model activeIndex={activeIndex} hero={hero} onReady={onReady} />
        </ModelBoundary>
      </Suspense>
    </Canvas>
  );
}
