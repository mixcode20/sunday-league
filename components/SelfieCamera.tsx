"use client";

import { useEffect, useRef, useState } from "react";
import { captureAvatarFromVideo } from "@/lib/avatarImage";

type SelfieCameraProps = {
  firstName?: string;
  onCapture: (photo: Blob) => void;
  onCancel: () => void;
  /** Camera unavailable or refused: fall back to the phone's own camera. */
  onFallback: () => void;
};

type CameraState = "starting" | "live" | "denied" | "unsupported";

// An in-app selfie view: the live front camera inside the same circle the
// photo will appear in, on the app's own colours, instead of handing off to
// the bare system camera. Falls back to the system camera if the browser
// can't or won't share it.
export default function SelfieCamera({
  firstName,
  onCapture,
  onCancel,
  onFallback,
}: SelfieCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<CameraState>("starting");
  const [capturing, setCapturing] = useState(false);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState("unsupported");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        setState("live");
      } catch {
        if (!cancelled) setState("denied");
      }
    };

    void start();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const capture = async () => {
    const video = videoRef.current;
    if (!video || state !== "live" || capturing) return;
    setCapturing(true);
    setFlash(true);
    window.setTimeout(() => setFlash(false), 180);
    try {
      const photo = await captureAvatarFromVideo(video);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      onCapture(photo);
    } catch {
      setCapturing(false);
    }
  };

  const unavailable = state === "denied" || state === "unsupported";

  return (
    <div className="relative overflow-hidden rounded-[12px] bg-[var(--color-primary-dark)] px-5 pb-6 pt-5 text-white">
      <p className="text-center text-sm font-semibold">
        {unavailable
          ? "Camera not available"
          : firstName
            ? `Smile, ${firstName}`
            : "Smile"}
      </p>
      <p className="mt-1 text-center text-xs text-white/60">
        {unavailable
          ? state === "denied"
            ? "Camera access was blocked. You can use your phone's camera instead."
            : "This browser can't open the camera here."
          : "Line your face up in the circle"}
      </p>

      <div className="relative mx-auto mt-5 aspect-square w-[min(68vw,240px)]">
        {/* Accent ring the photo will sit in. */}
        <div className="absolute -inset-1.5 rounded-full border-2 border-[var(--color-rank-gold)] opacity-90" />
        <div className="absolute inset-0 overflow-hidden rounded-full bg-black/40">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`h-full w-full -scale-x-100 object-cover transition-opacity duration-300 ${
              state === "live" ? "opacity-100" : "opacity-0"
            }`}
          />
          {state === "starting" ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/30 border-t-white motion-reduce:animate-none" />
            </div>
          ) : null}
          {unavailable ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-10 w-10 text-white/50" aria-hidden="true">
                <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
                <circle cx="12" cy="13" r="3.5" />
              </svg>
            </div>
          ) : null}
          <div
            className={`pointer-events-none absolute inset-0 bg-white transition-opacity duration-150 ${
              flash ? "opacity-80" : "opacity-0"
            }`}
          />
        </div>
      </div>

      <div className="mt-6 flex items-center justify-between">
        <button
          type="button"
          onClick={onCancel}
          className="w-20 text-left text-sm font-semibold text-white/75"
        >
          Cancel
        </button>
        {unavailable ? (
          <button
            type="button"
            onClick={onFallback}
            className="rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-[var(--color-primary-dark)]"
          >
            Use phone camera
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void capture()}
            disabled={state !== "live" || capturing}
            aria-label="Take photo"
            className="flex h-[68px] w-[68px] items-center justify-center rounded-full border-4 border-white/85 transition active:scale-95 disabled:opacity-40"
          >
            <span className="h-[52px] w-[52px] rounded-full bg-white" />
          </button>
        )}
        <span className="w-20" aria-hidden="true" />
      </div>
    </div>
  );
}
