declare module "*.svg" {
  import type { ComponentType, SvgProps } from "react-native-svg";

  const content: ComponentType<SvgProps>;
  export default content;
}
