import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
  CameraView,
  useCameraPermissions,
  type CameraType,
  type FlashMode,
} from "expo-camera";
import { Camera, SwitchCamera, X, Zap, ZapOff } from "lucide-react-native";
import { useBackClose, usePortal } from "@/components/ui/overlay-host";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";

/** A photo straight off the in-app camera, ready for the composer. */
export interface CameraCaptureShot {
  uri: string;
  width: number;
  height: number;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  onCapture: (shot: CameraCaptureShot) => void;
}

/**
 * Full-screen camera: flash top-left, zoom over the shutter, close / shutter / flip at the
 * bottom. Lives on the overlay portal, above the chat that opened it.
 */
export function CameraCapture({ visible, onClose, onCapture }: Props) {
  usePortal(visible ? <CameraBody onClose={onClose} onCapture={onCapture} /> : null);
  return null;
}

function CameraBody({
  onClose,
  onCapture,
}: Pick<Props, "onClose" | "onCapture">) {
  const insets = useSafeAreaInsets();
  const { isLight } = useAppTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>("back");
  const [flash, setFlash] = useState<FlashMode>("off");
  const [zoomed, setZoomed] = useState(false);
  const [ready, setReady] = useState(false);
  const [taking, setTaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const camera = useRef<CameraView>(null);
  const alive = useRef(true);
  useBackClose(onClose);

  useEffect(() => {
    return () => {
      alive.current = false;
    };
  }, []);

  // The camera is a black page even in the light theme, so the status icons must stay white.
  useEffect(() => {
    StatusBar.setStyle("light");
    return () => StatusBar.setStyle(isLight ? "dark" : "light");
  }, [isLight]);

  const granted = permission?.granted ?? false;
  /** Front-facing flash is the screen itself; the native camera maps "screen" to Retina flash. */
  const flashMode: FlashMode =
    facing === "front" && flash !== "off" ? "screen" : flash;

  const shoot = async () => {
    if (!granted || !ready || taking) return;
    setTaking(true);
    setError(null);
    haptics.medium();
    try {
      const photo = await camera.current?.takePictureAsync({ quality: 0.7 });
      if (!alive.current) return;
      if (!photo) throw new Error("Camera returned no photo");
      onCapture({ uri: photo.uri, width: photo.width, height: photo.height });
    } catch {
      setError("Couldn’t take that photo. Try again.");
      setTaking(false);
    }
  };

  const toggleFlash = () => {
    setFlash((mode) => (mode === "off" ? "on" : "off"));
    haptics.select();
  };

  const flip = () => {
    setFacing((side) => (side === "back" ? "front" : "back"));
    // The zoom is a property of the back lens; a selfie always starts wide.
    setZoomed(false);
    haptics.light();
  };

  const toggleZoom = () => {
    setZoomed((on) => !on);
    haptics.select();
  };

  const askForCamera = () => {
    if (permission?.canAskAgain === false) {
      void Linking.openSettings();
      return;
    }
    void requestPermission();
  };

  return (
    <View
      style={styles.root}
      accessibilityViewIsModal
      role="dialog"
      aria-label="Take a photo"
    >
      {granted ? (
        <CameraView
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing={facing}
          flash={flashMode}
          zoom={zoomed ? 0.2 : 0}
          mirror={facing === "front"}
          animateShutter
          onCameraReady={() => setReady(true)}
          onMountError={() =>
            setError("The camera couldn’t start. Close it and try again.")
          }
        />
      ) : null}

      {granted && !ready ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator color="#F5F3E6" />
        </View>
      ) : null}

      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) + 10 }]}>
        {granted ? (
          <Pressable
            onPress={toggleFlash}
            accessibilityRole="button"
            accessibilityLabel={
              flash === "off" ? "Turn flash on" : "Turn flash off"
            }
            accessibilityState={{ selected: flash !== "off" }}
            style={({ pressed }) => [
              styles.ring,
              styles.smallRing,
              flash !== "off" && styles.ringOn,
              pressed && styles.pressed,
            ]}
          >
            {flash === "off" ? (
              <ZapOff size={18} color="#F5F3E6" strokeWidth={1.8} />
            ) : (
              <Zap size={18} color="#0C0D08" strokeWidth={1.8} />
            )}
          </Pressable>
        ) : (
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close camera"
            style={({ pressed }) => [
              styles.ring,
              styles.smallRing,
              pressed && styles.pressed,
            ]}
          >
            <X size={18} color="#F5F3E6" strokeWidth={1.8} />
          </Pressable>
        )}
      </View>

      {permission === null ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator color="#F5F3E6" />
        </View>
      ) : null}

      {permission && !granted ? (
        <View
          style={[
            styles.center,
            styles.permission,
            { paddingBottom: insets.bottom + 40 },
          ]}
        >
          <View style={styles.permIcon}>
            <Camera size={26} color="#F5F3E6" />
          </View>
          <Text style={styles.permTitle}>Camera access needed</Text>
          <Text style={styles.permSub}>
            Allow camera access to photograph your meal.
          </Text>
          <Pressable
            onPress={askForCamera}
            accessibilityRole="button"
            accessibilityLabel={
              permission.canAskAgain === false
                ? "Open Settings"
                : "Allow camera access"
            }
            style={({ pressed }) => [
              styles.permBtn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.permBtnLabel}>
              {permission.canAskAgain === false
                ? "Open Settings"
                : "Allow camera"}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {granted ? (
        <View
          style={[
            styles.bottom,
            { paddingBottom: Math.max(insets.bottom, 16) + 18 },
          ]}
        >
          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Pressable
            onPress={toggleZoom}
            accessibilityRole="button"
            accessibilityLabel={`Zoom ${zoomed ? "2" : "1"} times. Tap to ${
              zoomed ? "zoom out" : "zoom in"
            }.`}
            style={({ pressed }) => [
              styles.zoomPill,
              zoomed && styles.zoomPillOn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.zoomText}>{zoomed ? "2x" : "1x"}</Text>
          </Pressable>

          <View style={styles.shutterRow}>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close camera"
              style={({ pressed }) => [
                styles.ring,
                styles.sideRing,
                pressed && styles.pressed,
              ]}
            >
              <X size={21} color="#F5F3E6" strokeWidth={1.8} />
            </Pressable>

            <Pressable
              onPress={shoot}
              disabled={!ready || taking}
              accessibilityRole="button"
              accessibilityLabel="Take photo"
              accessibilityState={{ disabled: !ready || taking, busy: taking }}
              style={({ pressed }) => [
                styles.shutter,
                (!ready || taking) && styles.shutterOff,
                pressed && styles.shutterPressed,
              ]}
            >
              <View style={styles.shutterCore}>
                {taking ? (
                  <ActivityIndicator color="#0C0D08" />
                ) : null}
              </View>
            </Pressable>

            <Pressable
              onPress={flip}
              accessibilityRole="button"
              accessibilityLabel="Flip camera"
              style={({ pressed }) => [
                styles.ring,
                styles.sideRing,
                pressed && styles.pressed,
              ]}
            >
              <SwitchCamera size={21} color="#F5F3E6" strokeWidth={1.8} />
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const INK = "#F5F3E6";
const RING = "rgba(245,243,230,0.38)";
const RING_ON = "#F5F3E6";

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0C0D08" },
  center: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    alignItems: "flex-start",
  },
  ring: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: RING,
    backgroundColor: "rgba(12,13,8,0.28)",
  },
  smallRing: { width: 46, height: 46 },
  sideRing: { width: 56, height: 56 },
  ringOn: { backgroundColor: RING_ON, borderColor: RING_ON },
  pressed: { opacity: 0.65 },
  bottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    paddingHorizontal: 28,
  },
  error: {
    color: INK,
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 12,
    paddingHorizontal: 24,
  },
  zoomPill: {
    minWidth: 54,
    height: 34,
    borderRadius: 17,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(12,13,8,0.5)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(245,243,230,0.22)",
    marginBottom: 20,
  },
  zoomPillOn: { backgroundColor: "rgba(245,243,230,0.16)" },
  zoomText: {
    color: INK,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  shutterRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  shutter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 3.5,
    borderColor: INK,
    alignItems: "center",
    justifyContent: "center",
  },
  shutterOff: { opacity: 0.45 },
  shutterPressed: { transform: [{ scale: 0.94 }] },
  shutterCore: {
    width: 61,
    height: 61,
    borderRadius: 31,
    backgroundColor: INK,
    alignItems: "center",
    justifyContent: "center",
  },
  permission: {
    paddingHorizontal: 40,
    gap: 10,
  },
  permIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
    backgroundColor: "rgba(245,243,230,0.08)",
  },
  permTitle: { color: INK, fontSize: 20, fontWeight: "600" },
  permSub: {
    color: "rgba(245,243,230,0.65)",
    fontSize: 14,
    fontWeight: "500",
    textAlign: "center",
    lineHeight: 20,
  },
  permBtn: {
    marginTop: 14,
    paddingHorizontal: 28,
    paddingVertical: 15,
    borderRadius: 18,
    backgroundColor: INK,
  },
  permBtnLabel: { color: "#0C0D08", fontSize: 16, fontWeight: "700" },
});
