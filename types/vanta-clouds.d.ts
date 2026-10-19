declare module 'vanta/dist/vanta.clouds.min' {
  import type { Camera, Scene, Vector2, WebGLRenderer } from 'three';
  import type { CloudsPalette } from '@/lib/clouds-palette';

  export type CloudsEffect = {
    req: number;
    renderer: WebGLRenderer | null;
    scene: Scene | null;
    camera: Camera;
    uniforms: {
      iTime: { value: number };
      iResolution: { value: Vector2 };
    };
    setOptions(options: CloudsPalette): void;
    destroy(): void;
  };

  export default function clouds(options: CloudsPalette & {
    el: HTMLElement;
    THREE: unknown;
    mouseControls: true;
    touchControls: true;
    gyroControls: false;
    mouseEase: false;
    minHeight: number;
    minWidth: number;
    scale: number;
    scaleMobile: number;
    speed: number;
  }): CloudsEffect;
}
