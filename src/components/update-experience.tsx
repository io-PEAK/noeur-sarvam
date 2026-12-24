import React from "react";
import { Linking, StyleSheet, View } from "react-native";
import { UpdateProgress } from "@/components/update-progress";
import { WhatsNewSheet } from "@/components/whats-new-sheet";
import { CHANGELOG_URL } from "@/data/whats-new";
import { useUpdates } from "@/updates/update-context";

/**
 * The update flow's full-screen pieces, mounted once above the app. The chip lives in
 * the dock for its geometry; the sheet and download page live here so they cover
 * Settings and every tab.
 */
export function UpdateExperience({ children }: { children: React.ReactNode }) {
  const {
    phase,
    available,
    sheet,
    downloadError,
    progress,
    progressVisible,
    startUpdate,
    restart,
    later,
    closeSheet,
  } = useUpdates();

  const openChangelog = () => {
    void Linking.openURL(CHANGELOG_URL).catch(() => {});
  };

  const covering = progressVisible && (phase === "downloading" || phase === "ready");

  return (
    <>
      <View
        style={[styles.app, covering && styles.appHidden]}
        pointerEvents={covering ? "none" : "auto"}
        accessibilityElementsHidden={covering}
        importantForAccessibility={covering ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>

      {covering ? (
        <View style={[StyleSheet.absoluteFill, styles.layer]}>
          <UpdateProgress
            progress={progress}
            version={available?.notes.version}
            ready={phase === "ready"}
            onRestart={restart}
            onLater={phase === "ready" ? later : undefined}
          />
        </View>
      ) : null}

      <WhatsNewSheet
        visible={sheet !== null}
        notes={sheet?.notes}
        onClose={closeSheet}
        primaryLabel={sheet?.kind === "available" ? "Update now" : "Got it"}
        onPrimary={
          sheet?.kind === "available" ? () => void startUpdate() : undefined
        }
        onOpenChangelog={openChangelog}
        error={sheet?.kind === "available" ? downloadError : null}
      />
    </>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  /** The full-screen update page owns every pixel; the dock and cloud never show through. */
  appHidden: { display: "none" },
  /** Above the tab dock (zIndex 20) and level with the portal layer. */
  layer: { zIndex: 40 },
});
