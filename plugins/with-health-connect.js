const { withAndroidManifest } = require("@expo/config-plugins");

const HC_PACKAGE = "com.google.android.apps.healthdata";

/** Health Connect is a separate APK on Android 13; the query lets getSdkStatus see it. */
module.exports = function withHealthConnectQuery(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!manifest.queries) manifest.queries = [{}];
    const queries = manifest.queries[0];
    if (!queries.package) queries.package = [];
    const listed = queries.package.some((item) => item.$?.["android:name"] === HC_PACKAGE);
    if (!listed) queries.package.push({ $: { "android:name": HC_PACKAGE } });
    return cfg;
  });
};
