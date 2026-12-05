import "server-only";

import { randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// Profile photos live in the public "avatars" bucket at <playerId>/<random>.<ext>.
// A new random name per upload means browsers never show a stale cached photo.
export const AVATAR_BUCKET = "avatars";
export const AVATAR_MAX_BYTES = 512 * 1024;
const EXTENSIONS: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

export const isAllowedAvatarType = (type: string) => type in EXTENSIONS;

const objectPathFromUrl = (url: string | null | undefined) => {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${AVATAR_BUCKET}/`;
  const index = url.indexOf(marker);
  return index === -1 ? null : decodeURIComponent(url.slice(index + marker.length));
};

export const uploadAvatar = async (
  supabase: SupabaseClient,
  playerId: string,
  file: Blob
): Promise<{ url: string } | { error: string }> => {
  const extension = EXTENSIONS[file.type];
  if (!extension) return { error: "Use a JPEG, PNG or WebP image." };
  if (file.size > AVATAR_MAX_BYTES) return { error: "That photo is too large." };

  const path = `${playerId}/${randomBytes(8).toString("hex")}.${extension}`;
  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (error) {
    console.error("[avatars] upload failed", error);
    return { error: "Failed to save photo." };
  }

  return { url: supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl };
};

// Best effort: a leftover object costs a few KB, a failed request costs the user.
export const deleteAvatarObject = async (supabase: SupabaseClient, url: string | null) => {
  const path = objectPathFromUrl(url);
  if (!path) return;
  const { error } = await supabase.storage.from(AVATAR_BUCKET).remove([path]);
  if (error) console.warn("[avatars] delete failed", { path, error });
};
