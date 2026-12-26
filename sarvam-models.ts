// Shared Sarvam endpoints and model ids; the worker holds the api key.
export const SARVAM_API_BASE = "https://api.sarvam.ai";

export const SARVAM_MODELS = {
  stt: "saaras:v4",
  tts: "bulbul:v4-flash",
  text: "sarvam-105b",
  translate: "mayura:v1",
  tokenFactory: "glm5.3-flash",
  prism: "sarvam-prism",
  document: "sarvam-vision",
} as const;
