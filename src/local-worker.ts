/// <reference lib="webworker" />
import { runHumanize, DEFAULT_API } from "./api/llm";
import { runLongformLocal } from "./api/longform-local";
import { setProtectedTerms } from "./engine/term-protect";
import type { LocalMessage, LocalRequest } from "./local-job";

const send = (message: LocalMessage) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<LocalRequest>) => {
  try {
    setProtectedTerms(data.terms);
    const local = {
      ...(data.local ?? {}),
      ...(data.voiceSample ? { voiceSample: data.voiceSample } : {}),
      onCandidate: (position: number, total: number) => send({ type: "progress", position, total }),
    };
    const result = data.longform
      ? runLongformLocal(data.text, {
          intensity: data.intensity,
          style: data.style,
          strictFidelity: data.strictFidelity,
          enhancementMode: data.enhancementMode,
          voiceSample: data.voiceSample,
        })
      : await runHumanize(
          data.text,
          data.intensity,
          {
            ...DEFAULT_API,
            enabled: false,
            style: data.style,
            strictFidelity: data.strictFidelity,
            voiceSample: data.voiceSample,
          },
          undefined,
          data.enhancementMode,
          data.genre,
          local,
          true,
        );
    send({ type: "completed", result });
  } catch (error) {
    send({ type: "failed", message: error instanceof Error ? error.message : String(error) });
  }
};
