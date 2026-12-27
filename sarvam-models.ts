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

// Content Studio Dubbing API; generation runs offline from scripts/content-studio.
export const SARVAM_DUBBING_BASE = "https://api.sarvam.ai/dubbing";

// Voice Agents signed-URL runtime; the worker proxies it so no agent key reaches the app.
export const SARVAM_VOICE_AGENT_RUNTIME_BASE = "https://apps.sarvam.ai/api/app-runtime";

// Cowork agent platform (Managed Agents REST); weekly reports run as a deployed Cowork agent.
export const SARVAM_COWORK_BASE = "https://chat.sarvamclaw.sarvam.ai";
export const SARVAM_COWORK_AGENT_NAME = "noeur-weekly-report";
