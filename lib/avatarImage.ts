// Browser-side: turn whatever the camera or library hands us (often a 4000px
// JPEG, or HEIC on iPhone, which Safari decodes for us) into a small square.
// Uploading ~20 KB instead of ~4 MB keeps it fast on a pitch-side connection.

const OUTPUT_SIZE = 256;

const loadImage = (file: Blob) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image."));
    };
    image.src = url;
  });

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

// Centre-crops a square out of the source and encodes it small.
// `mirror` flips it horizontally, so a selfie saves the way it looked live.
const encodeSquare = async (
  source: CanvasImageSource,
  width: number,
  height: number,
  mirror = false
): Promise<Blob> => {
  const side = Math.min(width, height);
  if (!side) throw new Error("Could not read that image.");

  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_SIZE;
  canvas.height = OUTPUT_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not process that image.");

  if (mirror) {
    context.translate(OUTPUT_SIZE, 0);
    context.scale(-1, 1);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(
    source,
    (width - side) / 2,
    (height - side) / 2,
    side,
    side,
    0,
    0,
    OUTPUT_SIZE,
    OUTPUT_SIZE
  );

  // Older Safari cannot encode WebP and silently returns PNG; use JPEG there.
  const webp = await toBlob(canvas, "image/webp", 0.85);
  if (webp && webp.type === "image/webp") return webp;
  const jpeg = await toBlob(canvas, "image/jpeg", 0.85);
  if (!jpeg) throw new Error("Could not process that image.");
  return jpeg;
};

export const prepareAvatar = async (file: Blob): Promise<Blob> => {
  const image = await loadImage(file);
  return encodeSquare(image, image.naturalWidth, image.naturalHeight);
};

// A frame from the in-app selfie camera.
export const captureAvatarFromVideo = (video: HTMLVideoElement) =>
  encodeSquare(video, video.videoWidth, video.videoHeight, true);
