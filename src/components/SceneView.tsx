import { useEffect, useRef } from 'react';
import { SceneEngine } from '../scene/SceneEngine';
import { useStore } from '../state/store';
import type { AudioEngine } from '../audio/AudioEngine';

export function SceneView({ audio, engineRef }: { audio: AudioEngine; engineRef: { current: SceneEngine | null } }) {
  const host = useRef<HTMLDivElement>(null);
  const error = useStore((s) => s.webglError);

  useEffect(() => {
    let engine: SceneEngine | null = null;
    try {
      engine = new SceneEngine(host.current!, audio);
      engineRef.current = engine;
    } catch (e) {
      console.error(e);
      useStore.getState().setWebglError('3D görünüm başlatılamadı. Tarayıcıda WebGL 2 ve donanım hızlandırmayı açıp sayfayı yenileyin.');
    }
    return () => {
      engine?.dispose();
      engineRef.current = null;
    };
  }, [audio, engineRef]);

  return (
    <>
      <div ref={host} className="absolute inset-0" />
      {error && <p className="absolute inset-0 m-auto h-fit max-w-md p-6 text-center text-lg">{error}</p>}
    </>
  );
}
