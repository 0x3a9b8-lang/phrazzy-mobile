// Allow bundling deck ZIPs from assets/decks via require() (see bundled-deck-zip-assets.ts).
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

if (!config.resolver.assetExts.includes('zip')) {
  config.resolver.assetExts.push('zip');
}
// expo-sqlite on web imports wa-sqlite.wasm; Metro must treat .wasm as a resolvable asset.
if (!config.resolver.assetExts.includes('wasm')) {
  config.resolver.assetExts.push('wasm');
}

module.exports = config;
