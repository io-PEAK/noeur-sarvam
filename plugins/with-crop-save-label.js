/**
 * expo-image-picker's Android cropper labels its confirm action "Crop" (all-caps via the theme).
 * In the profile-photo flow it only confirms the crop; "Save changes" commits in the dialog, so
 * "Save" fits better. Android merges app resources over same-named library resources, avoiding a
 * fork of the dependency.
 */
const { AndroidConfig, withStringsXml } = require("@expo/config-plugins");

module.exports = function withCropSaveLabel(config) {
  return withStringsXml(config, (cfg) => {
    cfg.modResults = AndroidConfig.Strings.setStringItem(
      [{ $: { name: "crop_image_menu_crop", translatable: "false" }, _: "Save" }],
      cfg.modResults,
    );
    return cfg;
  });
};
