"use server";

// Thin server-action wrappers for the admin video screens. Each target checks
// permission and validates input itself. Only known fields are forwarded where
// the browser must not choose a value (publish time).

import { addVideo } from "./addVideo";
import { updateVideo } from "./updateVideo";
import { setVideoStatus } from "./setVideoStatus";
import type {
  AddVideoInput,
  AddVideoResult,
  UpdateVideoInput,
  UpdateVideoResult,
  SetVideoStatusResult,
} from "@/types/video";

export async function addVideoAction(input: AddVideoInput): Promise<AddVideoResult> {
  return addVideo(input);
}

export async function updateVideoAction(input: UpdateVideoInput): Promise<UpdateVideoResult> {
  return updateVideo(input);
}

export async function publishVideoAction(input: {
  id: string;
  updatedAt: string;
}): Promise<SetVideoStatusResult> {
  // input?. because a server action can be called with anything; setVideoStatus
  // checks permission first and then validates.
  return setVideoStatus({
    id: input?.id,
    updatedAt: input?.updatedAt,
    action: "publish",
    publishedAt: new Date().toISOString(),
  });
}

export async function setVideoStatusAction(input: {
  id: string;
  action: "hide" | "unhide" | "delete";
  updatedAt: string;
}): Promise<SetVideoStatusResult> {
  return setVideoStatus({ id: input?.id, action: input?.action, updatedAt: input?.updatedAt });
}
