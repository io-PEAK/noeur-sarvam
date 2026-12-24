import { GlassButton } from "@/components/ui/glass-button";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  CameraView,
  scanFromURLAsync,
  useCameraPermissions,
  type BarcodeType,
} from "expo-camera";
import { Flashlight, FlashlightOff, ImagePlus, ScanLine, X } from "lucide-react-native";
import { HEADER_BUTTON_SIZE, HEADER_ICON_SIZE } from "@/constants/theme";
import { useAppTheme } from "@/theme/theme-context";
import { haptics } from "@/lib/haptics";
import { loadImagePicker, photoPickerAvailable } from "@/lib/photo";
import { parseScannedCode, type ParsedScan } from "@/lib/barcode";
import { useBackClose, usePortal } from "@/components/ui/overlay-host";

const INK = "#F5F3E6";
const DIM = "rgba(245,243,230,0.65)";
const CARD = "rgba(12,13,8,0.94)";

/** Every symbology expo-camera exposes, so EAN, ITF-14, GS1 DataMatrix and QR all decode. */
const BARCODE_TYPES: BarcodeType[] = [
  "aztec",
  "codabar",
  "code128",
  "code39",
  "code93",
  "datamatrix",
  "ean13",
  "ean8",
  "itf14",
  "pdf417",
  "qr",
  "upc_a",
  "upc_e",
];

export interface ScanResult {
  kind: "gtin" | "text";
  value: string;
  raw: string;
}

interface BarcodeScannerProps {
  visible: boolean;
  onClose: () => void;
  onResult: (result: ScanResult) => void;
}

/** Full-screen EAN/UPC/QR scanner; only a valid GTIN closes it, other payloads open a search card. */
export function BarcodeScanner({
  visible,
  onClose,
  onResult,
}: BarcodeScannerProps) {
  usePortal(
    visible ? <ScannerBody onClose={onClose} onResult={onResult} /> : null,
  );
  return null;
}

type PendingScan = Extract<ParsedScan, { kind: "text" | "link" }>;

function ScannerBody({
  onClose,
  onResult,
}: Pick<BarcodeScannerProps, "onClose" | "onResult">) {
  const { colors: c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [pending, setPending] = useState<PendingScan | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [mountError, setMountError] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);
  const [picking, setPicking] = useState(false);

  const locked = useRef(false);
  const lastScan = useRef<{ raw: string; at: number } | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resume = useCallback(() => {
    lastScan.current = null;
    locked.current = false;
    setPending(null);
    setHint(null);
  }, []);

  useBackClose(() => {
    if (pending) resume();
    else onClose();
  });

  useEffect(
    () => () => {
      if (hintTimer.current) clearTimeout(hintTimer.current);
    },
    [],
  );

  const flashInvalid = useCallback(() => {
    locked.current = true;
    haptics.medium();
    setHint("Couldn’t read that code. Hold steady.");
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => {
      hintTimer.current = null;
      setHint(null);
      locked.current = false;
    }, 1400);
  }, []);

  const handleDecoded = useCallback(
    (data: string, type: string) => {
      if (locked.current) return;
      const parsed = parseScannedCode(data, type);
      if (!parsed) return;
      const now = Date.now();
      const last = lastScan.current;
      if (last && last.raw === parsed.raw && now - last.at < 1600) return;
      lastScan.current = { raw: parsed.raw, at: now };

      if (parsed.kind === "invalid") {
        flashInvalid();
        return;
      }
      if (parsed.kind === "gtin") {
        locked.current = true;
        haptics.success();
        onResult({ kind: "gtin", value: parsed.gtin, raw: parsed.raw });
        return;
      }
      locked.current = true;
      haptics.medium();
      setPending(parsed);
    },
    [flashInvalid, onResult],
  );

  const pickPhoto = async () => {
    if (picking) return;
    if (!photoPickerAvailable()) {
      setHint("Photo scanning isn’t available in this version.");
      return;
    }
    setPicking(true);
    setHint(null);
    try {
      const Picker = await loadImagePicker();
      if (!Picker) {
        setHint("Couldn’t open your photos.");
        return;
      }
      const perm = await Picker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setHint("Photo access is off. Allow it in Settings.");
        return;
      }
      const res = await Picker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 1,
      });
      if (res.canceled || !res.assets?.[0]?.uri) return;
      const found = await scanFromURLAsync(res.assets[0].uri, BARCODE_TYPES);
      const first = found[0];
      if (!first) {
        setHint(Platform.OS === "ios" ? "No QR code in that photo." : "No barcode in that photo.");
        return;
      }
      // A photo result can land while an invalid read still holds the lock.
      locked.current = false;
      handleDecoded(first.data, first.type);
    } catch (e) {
      const why = e instanceof Error ? e.message : "";
      setHint(
        /MLKit|Google Play/i.test(why)
          ? "Photo scanning needs Google Play Services on this device."
          : "Couldn’t read that photo.",
      );
    } finally {
      setPicking(false);
    }
  };

  const granted = permission?.granted === true;
  const wantsSettings = permission !== null && !granted && !permission.canAskAgain;
  // expo-camera's iOS photo reader handles QR codes only.
  const photoLabel = Platform.OS === "ios" ? "Scan QR from photo" : "Scan from photo";

  return (
    <View style={[StyleSheet.absoluteFill, styles.root]}>
      {granted ? (
        mountError ? (
          <View style={styles.center}>
            <View style={styles.permIcon}>
              <ScanLine size={26} color={INK} />
            </View>
            <Text style={styles.permTitle}>Camera didn’t start</Text>
            <Text style={styles.permSub}>Try again, or reopen the scanner.</Text>
            <GlassButton
              onPress={() => {
                haptics.light();
                setMountError(false);
                setTorch(false);
                setCameraKey((k) => k + 1);
              }}
              accessibilityRole="button"
              accessibilityLabel="Try the camera again"
              style={({ pressed }) => [
                styles.permBtn,
                { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <Text style={[styles.permBtnLabel, { color: c.onAccentBlue }]}>
                Try again
              </Text>
            </GlassButton>
          </View>
        ) : (
          <CameraView
            key={cameraKey}
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
            onBarcodeScanned={
              pending
                ? undefined
                : (result) => handleDecoded(result.data, result.type)
            }
            onMountError={() => setMountError(true)}
          />
        )
      ) : permission === null ? (
        <View style={styles.center}>
          <ActivityIndicator color={INK} />
        </View>
      ) : (
        <View style={[styles.center, { paddingBottom: insets.bottom + 40 }]}>
          <View style={styles.permIcon}>
            <ScanLine size={26} color={INK} />
          </View>
          <Text style={styles.permTitle}>
            {wantsSettings ? "Camera access is off" : "Camera access needed"}
          </Text>
          <Text style={styles.permSub}>
            {wantsSettings
              ? "Turn on camera access in Settings to scan barcodes and QR codes."
              : "Point at a barcode or QR code and Noeur looks it up instantly."}
          </Text>
          <GlassButton
            onPress={() => {
              haptics.light();
              if (wantsSettings) void Linking.openSettings();
              else void requestPermission();
            }}
            accessibilityRole="button"
            accessibilityLabel={
              wantsSettings ? "Open Settings" : "Allow camera access"
            }
            style={({ pressed }) => [
              styles.permBtn,
              { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Text style={[styles.permBtnLabel, { color: c.onAccentBlue }]}>
              {wantsSettings ? "Open Settings" : "Allow camera"}
            </Text>
          </GlassButton>
        </View>
      )}

      {granted && !mountError && !pending && (
        <View style={styles.frame} pointerEvents="none">
          <ScanLine size={34} color={INK} />
          <Text style={styles.frameHint}>
            {hint ?? "Align the barcode or QR code inside the frame"}
          </Text>
        </View>
      )}

      {granted && !mountError && !pending && (
        <Pressable
          onPress={pickPhoto}
          disabled={picking}
          accessibilityRole="button"
          accessibilityLabel={photoLabel}
          style={({ pressed }) => [
            styles.photoBtn,
            { bottom: insets.bottom + 26, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          {picking ? (
            <ActivityIndicator size="small" color={INK} />
          ) : (
            <ImagePlus size={18} color={INK} strokeWidth={2.2} />
          )}
          <Text style={styles.photoLabel}>
            {picking ? "Reading photo" : photoLabel}
          </Text>
        </Pressable>
      )}

      {pending && (
        <View
          style={[
            styles.card,
            { bottom: insets.bottom + 18 },
          ]}
        >
          <Text style={styles.cardTitle}>
            {pending.kind === "link"
              ? "That’s a link, not a food code"
              : "Not a food barcode"}
          </Text>
          <Text style={styles.cardBody} numberOfLines={3}>
            {pending.kind === "link" ? pending.url : pending.text}
          </Text>
          <View style={styles.cardActions}>
            {pending.kind === "text" ? (
              <GlassButton
                onPress={() => {
                  haptics.light();
                  onResult({ kind: "text", value: pending.text, raw: pending.raw });
                }}
                accessibilityRole="button"
                accessibilityLabel="Search this code’s text"
                style={({ pressed }) => [
                  styles.cardPrimary,
                  { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Text style={[styles.cardPrimaryLabel, { color: c.onAccentBlue }]}>
                  Search this
                </Text>
              </GlassButton>
            ) : (
              <GlassButton
                onPress={() => {
                  haptics.light();
                  void Linking.openURL(pending.url).catch(() =>
                    setHint("Couldn’t open that link."),
                  );
                }}
                accessibilityRole="button"
                accessibilityLabel="Open this link"
                style={({ pressed }) => [
                  styles.cardPrimary,
                  { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Text style={[styles.cardPrimaryLabel, { color: c.onAccentBlue }]}>
                  Open link
                </Text>
              </GlassButton>
            )}
            <Pressable
              onPress={resume}
              accessibilityRole="button"
              accessibilityLabel="Scan another code"
              style={({ pressed }) => [
                styles.cardSecondary,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={styles.cardSecondaryLabel}>Scan again</Text>
            </Pressable>
          </View>
        </View>
      )}

      <View
        style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) + 8 }]}
      >
        <Text style={styles.topTitle}>Scan barcode</Text>
        <View style={styles.topActions}>
          {granted && !mountError ? (
            <Pressable
              onPress={() => {
                haptics.light();
                setTorch((v) => !v);
              }}
              accessibilityRole="button"
              accessibilityLabel={
                torch ? "Turn off the flashlight" : "Turn on the flashlight"
              }
              style={({ pressed }) => [
                styles.torch,
                {
                  backgroundColor: torch
                    ? "rgba(255,255,255,0.3)"
                    : "rgba(255,255,255,0.14)",
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              {torch ? (
                <FlashlightOff size={HEADER_ICON_SIZE} color={INK} strokeWidth={2.2} />
              ) : (
                <Flashlight size={HEADER_ICON_SIZE} color={INK} strokeWidth={2.2} />
              )}
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => {
              haptics.light();
              onClose();
            }}
            accessibilityRole="button"
            accessibilityLabel="Close scanner"
            style={({ pressed }) => [
              styles.torch,
              {
                backgroundColor: "rgba(255,255,255,0.14)",
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <X size={HEADER_ICON_SIZE} color={INK} strokeWidth={2.2} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0C0D08" },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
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
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  permTitle: { color: INK, fontSize: 20, fontWeight: "600" },
  permSub: {
    color: DIM,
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
  },
  permBtnLabel: { fontSize: 16, fontWeight: "700" },
  frame: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingHorizontal: 36,
  },
  frameHint: {
    color: "rgba(245,243,230,0.78)",
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
  },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  topActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  topTitle: { color: INK, fontSize: 17, fontWeight: "700" },
  torch: {
    width: HEADER_BUTTON_SIZE,
    height: HEADER_BUTTON_SIZE,
    borderRadius: HEADER_BUTTON_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  photoBtn: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  photoLabel: { color: INK, fontSize: 14, fontWeight: "600" },
  card: {
    position: "absolute",
    left: 18,
    right: 18,
    padding: 18,
    borderRadius: 22,
    backgroundColor: CARD,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
  },
  cardTitle: { color: INK, fontSize: 17, fontWeight: "600" },
  cardBody: {
    color: DIM,
    fontSize: 13,
    fontWeight: "500",
    lineHeight: 19,
    marginTop: 6,
  },
  cardActions: { flexDirection: "row", gap: 10, marginTop: 16 },
  cardPrimary: { paddingHorizontal: 18, paddingVertical: 12, borderRadius: 14 },
  cardPrimaryLabel: { fontSize: 15, fontWeight: "700" },
  cardSecondary: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
  },
  cardSecondaryLabel: { color: INK, fontSize: 15, fontWeight: "700" },
});
