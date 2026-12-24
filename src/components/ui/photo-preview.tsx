import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Text } from "@/components/ui/app-text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Check, Download, Pencil, Share, Trash2, X } from "lucide-react-native";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  LinearTransition,
} from "react-native-reanimated";
import { haptics } from "@/lib/haptics";
import { useBackClose } from "@/components/ui/overlay-host";
import { useReduceMotion } from "@/components/ui/ai-status";
import { PhotoEditor, type EditedPhoto } from "@/components/ui/photo-editor";

/**
 * Full-screen photo viewer for composer attachments and sent photos: horizontal paging, a bar
 * with share/save and, before sending, crop and delete. Lives on the overlay layer, not a <Modal>
 * (which sizes differently on Android); photo modules load on first use.
 */

export interface PreviewPhoto {
  uri: string;
  /** Pixel size of the file being shown; omitted for photos already sent. */
  width?: number;
  height?: number;
  bytes?: number;
}

interface Props {
  photos: PreviewPhoto[];
  /** Photo shown first when the viewer opens. */
  index?: number;
  onClose: () => void;
  /** When provided, the viewer offers Delete (composer attachments only). */
  onRemove?: (index: number) => void;
  /** When provided, the viewer offers Edit with a crop tool (composer attachments only). */
  onEdit?: (index: number, photo: EditedPhoto) => void;
}

type Busy = "save" | "share" | null;

export function PhotoPreview({ photos, index = 0, onClose, onRemove, onEdit }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduce = useReduceMotion();
  const [active, setActive] = useState(Math.min(index, Math.max(0, photos.length - 1)));
  const [busy, setBusy] = useState<Busy>(null);
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The composer's keyboard would otherwise sit over the action bar.
  useEffect(() => {
    Keyboard.dismiss();
  }, []);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  // Registered after the chat's own back handler, so Android back closes the viewer first.
  useBackClose(onClose);

  const say = (message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2400);
  };

  // A delete can leave `active` past the new end until the list reports back.
  const safe = Math.max(0, Math.min(active, photos.length - 1));
  const current = photos[safe];
  const hasDelete = !!onRemove;
  const hasEdit = !!onEdit;

  const share = async () => {
    if (!current || busy) return;
    setBusy("share");
    try {
      const Sharing = await import("expo-sharing");
      if (!(await Sharing.isAvailableAsync())) {
        say("Sharing isn’t available on this device.");
        return;
      }
      await Sharing.shareAsync(current.uri, {
        mimeType: "image/jpeg",
        dialogTitle: "Share photo",
        UTI: "public.jpeg",
      });
    } catch {
      say("Couldn’t share this photo.");
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!current || busy || saved) return;
    setBusy("save");
    try {
      const MediaLibrary = await import("expo-media-library");
      const perm = await MediaLibrary.requestPermissionsAsync(true, ["photo"]);
      if (perm.status !== "granted") {
        say("Photo access is off. Allow it in Settings.");
        return;
      }
      await MediaLibrary.Asset.create(current.uri);
      haptics.success();
      setSaved(true);
      say("Saved to your photos");
    } catch {
      say("Couldn’t save this photo. Update the app and try again.");
    } finally {
      setBusy(null);
    }
  };

  const remove = () => {
    if (!onRemove) return;
    haptics.light();
    if (photos.length > 1) {
      const target = Math.min(safe, photos.length - 2);
      setActive(target);
    }
    onRemove(safe);
  };

  /** The crop tool returned a new file: show it here and hand it back to the composer. */
  const finishEdit = (photo: EditedPhoto) => {
    setEditing(false);
    setSaved(false);
    onEdit?.(safe, photo);
  };

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width));
    if (next !== active) {
      setActive(next);
      setSaved(false);
    }
  };

  if (!photos.length) return null;

  return (
    <Animated.View
      entering={reduce ? undefined : FadeIn.duration(150)}
      exiting={reduce ? undefined : FadeOut.duration(140)}
      style={[StyleSheet.absoluteFill, styles.root]}
      accessibilityViewIsModal
      role="dialog"
      aria-label="Photo preview"
    >
      <FlatList
        data={photos}
        keyExtractor={(photo, i) => `${photo.uri}-${i}`}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={safe}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={onScrollEnd}
        style={styles.pager}
        renderItem={({ item }) => (
          <View style={[styles.page, { width }]}>
            <Image
              source={{ uri: item.uri }}
              style={styles.image}
              contentFit="contain"
              transition={120}
              accessibilityLabel="Photo preview"
            />
          </View>
        )}
      />

      <Animated.View
        entering={reduce ? undefined : FadeInDown.duration(180)}
        style={[styles.top, { paddingTop: insets.top + 10 }]}
      >
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close photo"
          style={({ pressed }) => [styles.circle, pressed && styles.pressed]}
        >
          <X size={21} color="#FFFFFF" strokeWidth={2.4} />
        </Pressable>
        <Animated.View
          key={safe}
          entering={reduce ? undefined : FadeIn.duration(120)}
          style={styles.heading}
        >
          {photos.length > 1 ? (
            <Text style={styles.counter}>
              {safe + 1} of {photos.length}
            </Text>
          ) : null}
          {current && (current.width || current.bytes) ? (
            <Text style={styles.detail}>{detailOf(current)}</Text>
          ) : null}
        </Animated.View>
        <View style={styles.circleSpacer} />
      </Animated.View>

      {notice ? (
        <Animated.View
          entering={reduce ? undefined : FadeIn.duration(140)}
          exiting={reduce ? undefined : FadeOut.duration(100)}
          style={[styles.noticeWrap, { bottom: insets.bottom + 152 }]}
          pointerEvents="none"
        >
          <Text style={styles.notice}>{notice}</Text>
        </Animated.View>
      ) : null}

      <Animated.View
        entering={reduce ? undefined : FadeInUp.delay(20).duration(200)}
        style={[styles.bar, { paddingBottom: insets.bottom + 14 }]}
      >
        {photos.length > 1 ? (
          <View style={styles.dots} pointerEvents="none">
            {photos.map((photo, i) => (
              <Animated.View
                key={`${photo.uri}-dot-${i}`}
                layout={reduce ? undefined : LinearTransition.duration(160)}
                style={[styles.dot, i === safe && styles.dotOn]}
              />
            ))}
          </View>
        ) : null}
        <View style={styles.actions}>
        <Action
          icon={
            busy === "share" ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Share size={21} color="#FFFFFF" strokeWidth={2.2} />
            )
          }
          label="Share"
          onPress={share}
          disabled={busy !== null}
        />
        <Action
          icon={
            busy === "save" ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : saved ? (
              <Check size={21} color="#FFFFFF" strokeWidth={2.6} />
            ) : (
              <Download size={21} color="#FFFFFF" strokeWidth={2.2} />
            )
          }
          label={saved ? "Saved" : "Save"}
          onPress={save}
          disabled={busy !== null || saved}
        />
        {hasEdit ? (
          <Action
            icon={<Pencil size={20} color="#FFFFFF" strokeWidth={2.2} />}
            label="Edit"
            onPress={() => {
              haptics.light();
              setEditing(true);
            }}
            disabled={busy !== null}
          />
        ) : null}
        {hasDelete ? (
          <Action
            icon={<Trash2 size={21} color="#FF8A80" strokeWidth={2.2} />}
            label="Delete"
            labelColor="#FF8A80"
            onPress={remove}
            disabled={busy !== null}
          />
        ) : null}
        </View>
      </Animated.View>

      {editing && current ? (
        <PhotoEditor
          uri={current.uri}
          onCancel={() => setEditing(false)}
          onDone={finishEdit}
        />
      ) : null}
    </Animated.View>
  );
}

function Action({
  icon,
  label,
  onPress,
  disabled,
  labelColor,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  labelColor?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.dimmed]}
    >
      <View style={styles.actionCircle}>{icon}</View>
      <Text style={[styles.actionLabel, labelColor ? { color: labelColor } : null]}>{label}</Text>
    </Pressable>
  );
}

/** "1080 × 608 · 98 KB" — the line the system photo viewer shows above the plate. */
function detailOf(photo: PreviewPhoto): string {
  const dims =
    photo.width && photo.height ? `${Math.round(photo.width)} × ${Math.round(photo.height)}` : "";
  const size = photo.bytes ? `${Math.max(1, Math.round(photo.bytes / 1024))} KB` : "";
  return [dims, size].filter(Boolean).join(" · ");
}

const styles = StyleSheet.create({
  root: { backgroundColor: "#000000", zIndex: 20 },
  pager: { flex: 1 },
  page: { height: "100%", alignItems: "center", justifyContent: "center" },
  // The image fills the page; contain keeps the whole plate visible without cropping.
  image: { width: "100%", height: "100%" },
  top: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(28,28,32,0.72)",
  },
  circleSpacer: { width: 40 },
  heading: { alignItems: "center", gap: 2 },
  counter: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 14,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  detail: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 11.5,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  pressed: { opacity: 0.65 },
  dimmed: { opacity: 0.45 },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    gap: 10,
    paddingTop: 12,
  },
  actions: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-evenly",
    alignSelf: "stretch",
  },
  dots: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255,255,255,0.32)",
  },
  dotOn: { width: 14, backgroundColor: "#FFFFFF" },
  action: { alignItems: "center", gap: 7, minWidth: 56 },
  actionCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(28,28,32,0.72)",
  },
  actionLabel: { color: "rgba(255,255,255,0.88)", fontSize: 12, fontWeight: "600" },
  noticeWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    paddingHorizontal: 24,
  },
  notice: {
    overflow: "hidden",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
    backgroundColor: "rgba(40,40,46,0.92)",
  },
});
