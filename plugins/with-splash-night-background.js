/**
 * Expo maps `backgroundColor` to Android's `activityBackground` (the window between splash and
 * first RN frame) with no dark-mode variant, so dark devices flash light. This writes the night value.
 */
const { withAndroidColorsNight } = require("@expo/config-plugins");

function setColor(xml, name, value) {
  if (!xml.resources || typeof xml.resources === "string") {
    xml.resources = {};
  }
  const colors = xml.resources.color || (xml.resources.color = []);
  const existing = colors.find((item) => item.$ && item.$.name === name);
  if (existing) {
    existing._ = value;
  } else {
    colors.push({ $: { name }, _: value });
  }
  return xml;
}

module.exports = function withSplashNightBackground(config) {
  return withAndroidColorsNight(config, (config) => {
    config.modResults = setColor(config.modResults, "activityBackground", "#10120C");
    return config;
  });
};
