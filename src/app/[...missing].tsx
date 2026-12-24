import { NotFoundView } from "@/components/not-found-view";
import { useHideDock } from "@/components/dock-visibility";

export default function MissingScreen() {
  useHideDock();
  return <NotFoundView />;
}
