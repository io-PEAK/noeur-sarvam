const { getSentryExpoConfig } = require("@sentry/react-native/metro");

// Sentry's serializer adds a Debug ID to each bundle and source map, so release stack
// traces show readable file names instead of minified symbols.
const config = getSentryExpoConfig(__dirname);

// SVG illustrations become React components through react-native-svg, so Metro resolves
// them as source modules rather than binary assets.
config.transformer.babelTransformerPath = require.resolve("react-native-svg-transformer");
config.resolver.assetExts = config.resolver.assetExts.filter((ext) => ext !== "svg");
config.resolver.sourceExts.push("svg");

module.exports = config;
