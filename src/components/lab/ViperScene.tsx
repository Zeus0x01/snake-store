'use client';

import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Center, ContactShadows, OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';

type Tint = 'source' | 'black';

type Props = {
  tint: Tint;
  autoRotate: boolean;
  onReady: () => void;
  onFps?: (fps: number) => void;
  onError?: () => void;
  resetSignal?: number;
};

class ModelBoundary extends Component<
  { children: ReactNode; onError?: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('VIPER model failed', error);
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Model({ tint, onReady }: { tint: Tint; onReady: () => void }) {
  const { scene } = useGLTF('/models/viper.glb', false, true);
  const originals = useMemo(() => {
    const colors = new Map<THREE.Material, THREE.Color>();
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (!material) continue;
        const standard = material as THREE.MeshStandardMaterial;
        if (standard.color) colors.set(material, standard.color.clone());
        standard.side = THREE.DoubleSide;
        standard.envMapIntensity = 0.75;
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap'] as const) {
          const texture = standard[key];
          if (texture) texture.anisotropy = 4;
        }
      }
    });
    return colors;
  }, [scene]);

  useEffect(() => {
    const multiplier = tint === 'black' ? 0.2 : 1;
    for (const [material, original] of originals) {
      const standard = material as THREE.MeshStandardMaterial;
      standard.color.copy(original).multiplyScalar(multiplier);
    }
  }, [originals, tint]);

  useEffect(() => {
    onReady();
  }, [onReady]);

  const box = useMemo(() => new THREE.Box3().setFromObject(scene), [scene]);
  const height = useMemo(() => {
    const size = box.getSize(new THREE.Vector3());
    return size.y || 1;
  }, [box]);
  const scale = 2.6 / height;

  return (
    <Center>
      <group scale={scale} rotation={[0, 0, 0]}>
        <primitive object={scene} />
      </group>
    </Center>
  );
}

function FpsMeter({ onFps }: { onFps?: (fps: number) => void }) {
  const frames = useRef(0);
  const last = useRef(0);

  useFrame(() => {
    const now = performance.now();
    if (!last.current) last.current = now;
    frames.current += 1;
    if (now - last.current >= 1000) {
      onFps?.(Math.round((frames.current * 1000) / (now - last.current)));
      frames.current = 0;
      last.current = now;
    }
  });

  return null;
}

function Rotator({
  autoRotate,
  onInteractingChange,
  resetSignal,
}: {
  autoRotate: boolean;
  onInteractingChange: (value: boolean) => void;
  resetSignal?: number;
}) {
  const controls = useRef<OrbitControlsImpl>(null);
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resume.current) clearTimeout(resume.current);
    },
    [],
  );

  useEffect(() => {
    if (resetSignal === undefined || resetSignal === 0) return;
    controls.current?.reset();
  }, [resetSignal]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      minDistance={3.5}
      maxDistance={8}
      autoRotateSpeed={0.7}
      autoRotate={autoRotate}
      onStart={() => {
        if (resume.current) clearTimeout(resume.current);
        onInteractingChange(true);
      }}
      onEnd={() => {
        if (resume.current) clearTimeout(resume.current);
        resume.current = setTimeout(() => onInteractingChange(false), 1800);
      }}
    />
  );
}

export default function ViperScene({
  tint,
  autoRotate,
  onReady,
  onFps,
  onError,
  resetSignal,
}: Props) {
  const [interacting, setInteracting] = useState(false);

  return (
    <Canvas
      className="lab-canvas-inner"
      dpr={[1, 1.75]}
      camera={{ position: [0, 0, 6.8], fov: 32, near: 0.1, far: 30 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        gl.outputColorSpace = THREE.SRGBColorSpace;
      }}
    >
      <ambientLight intensity={0.9} />
      <directionalLight position={[3, 5, 4]} intensity={2.4} />
      <directionalLight position={[-4, 2, 2]} intensity={0.8} />
      <directionalLight position={[0, 2.5, -4]} intensity={1.4} color="#FF2E12" />

      <Suspense fallback={null}>
        <ModelBoundary onError={onError}>
          <Model tint={tint} onReady={onReady} />
          <ContactShadows
            position={[0, -1.31, 0]}
            opacity={0.32}
            scale={6}
            blur={2.4}
            far={4}
            resolution={256}
            frames={1}
          />
        </ModelBoundary>
      </Suspense>

      <Rotator
        autoRotate={autoRotate && !interacting}
        onInteractingChange={setInteracting}
        resetSignal={resetSignal}
      />
      <FpsMeter onFps={onFps} />
    </Canvas>
  );
}
