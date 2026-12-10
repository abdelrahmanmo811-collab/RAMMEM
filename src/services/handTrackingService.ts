import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { HandLandmarkPoint } from '../types/game';

export interface HandDetectionFrame {
  landmarks: HandLandmarkPoint[];
  handedness: 'Left' | 'Right' | null;
}

class HandTrackingService {
  private landmarker: HandLandmarker | null = null;
  private initPromise: Promise<HandLandmarker> | null = null;
  private lastVideoTime = -1;

  public isReady(): boolean {
    return this.landmarker !== null;
  }

  public async initialize(): Promise<HandLandmarker> {
    if (this.landmarker) return this.landmarker;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
      try {
        const lm = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/hand_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        this.landmarker = lm;
        return lm;
      } catch {
        // Fallback cleanly to CPU delegate on systems without WebGL2 support
        const lmCpu = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/mediapipe/hand_landmarker.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        this.landmarker = lmCpu;
        return lmCpu;
      }
    })();

    try {
      return await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  public detectFrame(video: HTMLVideoElement): HandDetectionFrame | null {
    if (!this.landmarker || video.readyState < 2) {
      return null;
    }

    if (video.currentTime === this.lastVideoTime) {
      return null;
    }
    this.lastVideoTime = video.currentTime;

    try {
      const result = this.landmarker.detectForVideo(video, performance.now());
      if (!result.landmarks || result.landmarks.length === 0) {
        return { landmarks: [], handedness: null };
      }

      const rawLandmarks = result.landmarks[0];
      const landmarks: HandLandmarkPoint[] = rawLandmarks.map((pt) => ({
        x: pt.x,
        y: pt.y,
        z: pt.z ?? 0,
      }));

      let handedness: 'Left' | 'Right' | null = null;
      if (result.handednesses && result.handednesses[0] && result.handednesses[0][0]) {
        const cat = result.handednesses[0][0].categoryName;
        if (cat === 'Left' || cat === 'Right') {
          handedness = cat;
        }
      }

      return { landmarks, handedness };
    } catch {
      return null;
    }
  }

  public resetVideoClock(): void {
    this.lastVideoTime = -1;
  }
}

export const handTrackingService = new HandTrackingService();
