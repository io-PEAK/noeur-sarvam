import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast-provider";
import { friendlyErrorMessage } from "@/lib/errors";
import {
  APP_ICONS_SUPPORTED,
  appIconOption,
  currentAppIconId,
  setAppIcon,
  type AppIconId,
} from "@/lib/app-icons";

/** The launcher icon is native state, so read it once and keep the picker in step. Blue is the
 *  default: switching back passes `null`, selecting the alias that inherits app.json's icon. */
export function useAppIcon() {
  const toast = useToast();
  const [current, setCurrent] = useState<AppIconId>(currentAppIconId);
  const [pending, setPending] = useState<AppIconId | null>(null);

  const choose = useCallback(
    async (id: AppIconId): Promise<boolean> => {
      if (pending) return false;
      if (id === current) return true;
      setPending(id);
      try {
        await setAppIcon(id);
        setCurrent(id);
        return true;
      } catch (error) {
        toast.show({
          title: "Couldn’t change the app icon",
          body: friendlyErrorMessage(error, "Try again, or pick another icon."),
          key: "app-icon-error",
          placement: "top",
        });
        return false;
      } finally {
        setPending(null);
      }
    },
    [current, pending, toast],
  );

  return {
    supported: APP_ICONS_SUPPORTED,
    current,
    currentOption: appIconOption(current),
    pending,
    choose,
  };
}
