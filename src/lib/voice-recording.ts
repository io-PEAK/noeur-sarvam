import { RecordingPresets, type RecordingOptions } from "expo-audio";

/** Tuned for hands-free chat: mono, speech-oriented Android source, metering for end-of-turn. */
export const VOICE_CONVERSATION_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: ".m4a",
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 96000,
  isMeteringEnabled: true,
  android: {
    outputFormat: "mpeg4",
    audioEncoder: "aac",
    audioSource: "voice_communication",
  },
  ios: RecordingPresets.HIGH_QUALITY.ios,
};