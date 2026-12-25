/** Central event catalog. Every cross-module EventBus name must exist here. */
const OpenGeoEvents = Object.freeze({
  VIEWPORT_CHANGED: 'viewport:changed',
  CAMERA_INTENT: 'camera:intent',
  SYNC_COMP_CHANGED: 'sync:compChanged',
  SYNC_AE_CAMERA: 'sync:aeCamera',
  SYNC_HEALTH: 'sync:health',
  UI_STATUS: 'ui:status',
  UI_DOWNLOAD_MODAL: 'ui:download_modal',
  TOAST_SHOW: 'toast:show',
  TILES_LOADED: 'tiles:loaded',
  TILES_ERROR: 'tiles:error',
  TILES_ALL_LOADED: 'tiles:allLoaded',
  TILES_RENDER_READY: 'tiles:renderReady',
  OVERLAY_CHANGED: 'overlay:changed',
  MARKER_ADD: 'marker:add',
  MARKER_CLEAR: 'marker:clear',
  GEOJSON_LOAD: 'geojson:load',
  GEOJSON_CLEAR: 'geojson:clear',
  GEOJSON_LOAD_COUNTRY_REGIONS: 'geojson:loadCountryRegions',
  GEOJSON_LOAD_OSM_REGION: 'geojson:loadOsmRegion',
  PROVIDERS_UPDATED: 'providers:updated',
  SETTINGS_SOURCE_CHANGED: 'settings:sourceChanged',
  SETTINGS_TILE_SIZE_CHANGED: 'settings:tileSizeChanged',
  SETTINGS_THEME_CHANGED: 'settings:themeChanged',
  SEARCH_DRAW_COUNTRY_OUTLINE: 'search:drawCountryOutline',
  SEARCH_DRAW_CONTINENT_OUTLINE: 'search:drawContinentOutline',
  SEARCH_DRAW_STUDIO_COUNTRY_OUTLINE: 'search:drawStudioCountryOutline',
  SEARCH_DRAW_ULTRA_OSM_COUNTRY_OUTLINE: 'search:drawUltraOsmCountryOutline',
  SEARCH_COUNTRY_HIGHLIGHT: 'search:countryHighlight',
  SEARCH_COUNTRY_JUMP: 'search:countryJump',
  STITCH_PROGRESS: 'stitch:progress',
  STITCH_COMPLETE: 'stitch:complete',
  OPERATION_PROGRESS: 'operation:progress',
  OPERATION_RESULT: 'operation:result',
  ERROR_REPORT: 'error:report',
  PROJECT_MAPS_THUMBNAIL_UPDATED: 'project-maps:thumbnail-updated',
  FINALIZE_STATE_CHANGE: 'finalize:stateChange',
  SYNC_STATE_CHANGE: 'sync:stateChange',
  COMPOSITION_RESIZED: 'composition:resized',
  STUDIO_TAB_CHANGED: 'studio:tabChanged',
  STUDIO_CAMERA_SYNCED: 'studio:cameraSynced',
  STUDIO_SCENE_PREFS_CHANGED: 'studio:scenePrefsChanged',
  STUDIO_LIVE_SYNC_STATE: 'studio:liveSyncState',
  PALETTE_CHANGED: 'palette:changed',
  LABEL_PROFILE_CHANGED: 'label:profileChanged',
  CAMERA_MOTION_APPLIED: 'camera-motion:applied'
});

const isObject = value => !!value && typeof value === 'object';
const isMessage = value => isObject(value) && typeof value.message === 'string';
const isCamera = value => isObject(value) && Number.isFinite(value.lat) && Number.isFinite(value.lng) && Number.isFinite(value.zoom);
const anyPayload = () => true;

const OpenGeoEventCatalog = Object.freeze({
  'viewport:changed': { owner: 'Viewport', mode: 'sync', publishers: ['Viewport'], subscribers: ['App', 'AESyncEngine'], validate: isCamera },
  'camera:intent': { owner: 'MapSession', mode: 'sync', publishers: ['InputController'], subscribers: ['MapSession'], validate: isCamera },
  'sync:compChanged': { owner: 'AESyncEngine', mode: 'async-listeners', publishers: ['AESyncEngine'], subscribers: ['App'], validate: value => isObject(value) && value.newId !== undefined },
  'sync:aeCamera': { owner: 'AESyncEngine', mode: 'sync', publishers: ['AESyncEngine'], subscribers: ['App'], validate: isCamera },
  'sync:health': { owner: 'AESyncEngine', mode: 'sync', publishers: ['AESyncEngine'], subscribers: ['Diagnostics'], validate: isObject },
  'ui:status': { owner: 'OperationPresenter', mode: 'sync', publishers: ['Application'], subscribers: ['App'], validate: isMessage },
  'ui:download_modal': { owner: 'OperationPresenter', mode: 'sync', publishers: ['FinalizeController', 'SyncManager'], subscribers: ['App'], validate: value => isObject(value) && typeof value.show === 'boolean' },
  'toast:show': { owner: 'OperationPresenter', mode: 'sync', publishers: ['Application'], subscribers: ['Toast'], validate: isMessage },
  'tiles:loaded': { owner: 'TileDownloader', mode: 'sync', publishers: ['TileDownloader'], subscribers: ['TileManager'], validate: value => isObject(value) && typeof value.key === 'string' },
  'tiles:error': { owner: 'TileDownloader', mode: 'sync', publishers: ['TileDownloader'], subscribers: ['TileManager'], validate: value => isObject(value) && typeof value.key === 'string' },
  'tiles:allLoaded': { owner: 'TileDownloader', mode: 'sync', publishers: ['TileDownloader'], subscribers: [], validate: anyPayload },
  'tiles:renderReady': { owner: 'TileManager', mode: 'sync', publishers: ['TileManager'], subscribers: ['App'], validate: value => Array.isArray(value) },
  'overlay:changed': { owner: 'Overlay', mode: 'sync', publishers: ['Overlay', 'TileManager'], subscribers: ['App'], validate: anyPayload },
  'marker:add': { owner: 'MarkerLayer', mode: 'sync', publishers: ['SearchPanel', 'InputHandler'], subscribers: ['MarkerLayer'], validate: value => isObject(value) && Number.isFinite(value.lat) && Number.isFinite(value.lng) },
  'marker:clear': { owner: 'MarkerLayer', mode: 'sync', publishers: ['App'], subscribers: ['MarkerLayer'], validate: anyPayload },
  'geojson:load': { owner: 'GeoJSONLayer', mode: 'sync', publishers: ['GeoJSONController'], subscribers: ['GeoJSONLayer'], validate: value => typeof value === 'string' || isObject(value) },
  'geojson:clear': { owner: 'GeoJSONLayer', mode: 'sync', publishers: ['App'], subscribers: ['GeoJSONLayer'], validate: anyPayload },
  'geojson:loadCountryRegions': { owner: 'GeoJSONAdminRegionsView', mode: 'async-listeners', publishers: ['CountryActionBar'], subscribers: ['GeoJSONAdminRegionsView'], validate: value => isObject(value) && typeof value.iso3 === 'string' },
  'geojson:loadOsmRegion': { owner: 'GeoJSONAdminRegionsView', mode: 'async-listeners', publishers: ['SearchPanel'], subscribers: ['GeoJSONAdminRegionsView'], validate: value => isObject(value) && (typeof value.osmId === 'string' || typeof value.osmId === 'number') && typeof value.osmType === 'string' },
  'providers:updated': { owner: 'ProviderManager', mode: 'sync', publishers: ['ProviderManager'], subscribers: ['App'], validate: anyPayload },
  'settings:sourceChanged': { owner: 'SettingsPanel', mode: 'sync', publishers: ['SettingsPanel'], subscribers: ['App'], validate: value => typeof value === 'string' && !!value },
  'settings:tileSizeChanged': { owner: 'SettingsPanel', mode: 'sync', publishers: ['SettingsPanel'], subscribers: ['App'], validate: value => value === 256 || value === 512 },
  'settings:themeChanged': { owner: 'SettingsPanel', mode: 'sync', publishers: ['SettingsPanel'], subscribers: ['App'], validate: value => typeof value === 'string' },
  'search:drawCountryOutline': { owner: 'SearchPanel', mode: 'async-listeners', publishers: ['SearchPanel'], subscribers: ['VectorMapManager'], validate: value => isObject(value) && typeof value.countryCode === 'string' },
  'search:drawContinentOutline': { owner: 'SearchPanel', mode: 'async-listeners', publishers: ['SearchPanel'], subscribers: ['VectorMapManager'], validate: value => isObject(value) && typeof value.continentCode === 'string' },
  'search:drawStudioCountryOutline': { owner: 'SearchPanel', mode: 'async-listeners', publishers: ['SearchPanel'], subscribers: ['VectorMapManager'], validate: value => isObject(value) && typeof value.countryCode === 'string' },
  'search:drawUltraOsmCountryOutline': { owner: 'SearchPanel', mode: 'async-listeners', publishers: ['SearchPanel'], subscribers: ['VectorMapManager'], validate: value => isObject(value) && typeof value.countryCode === 'string' },
  'search:countryHighlight': { owner: 'SearchPanel', mode: 'sync', publishers: ['SearchPanel'], subscribers: ['App', 'CountryHighlightLayer'], validate: value => value === null || (isObject(value) && typeof value.countryCode === 'string') },
  'search:countryJump': { owner: 'SearchPanel', mode: 'sync', publishers: ['SearchPanel'], subscribers: ['App', 'CountryHighlightLayer'], validate: value => isObject(value) && typeof value.countryCode === 'string' },
  'stitch:progress': { owner: 'MegaTileStitcher', mode: 'sync', publishers: ['MegaTileStitcher'], subscribers: ['App'], validate: isObject },
  'stitch:complete': { owner: 'MegaTileStitcher', mode: 'sync', publishers: ['MegaTileStitcher'], subscribers: ['App'], validate: isObject },
  'operation:progress': { owner: 'OperationManager', mode: 'sync', publishers: ['LongRunningOperation'], subscribers: ['OperationPresenter', 'OperationLogger'], validate: value => isObject(value) && typeof value.operationId === 'string' && typeof value.phase === 'string' },
  'operation:result': { owner: 'OperationManager', mode: 'sync', publishers: ['LongRunningOperation'], subscribers: ['OperationPresenter', 'OperationLogger'], validate: value => isObject(value) && typeof value.operationId === 'string' && typeof value.ok === 'boolean' },
  'error:report': { owner: 'ErrorBoundary', mode: 'sync', publishers: ['Application'], subscribers: ['OperationLogger'], validate: value => isObject(value) && typeof value.code === 'string' },
  'project-maps:thumbnail-updated': { owner: 'FinalizeController', mode: 'sync', publishers: ['FinalizeController'], subscribers: ['ProjectMapsPanel'], validate: value => isObject(value) && typeof value.documentId === 'string' },
  'finalize:stateChange': { owner: 'FinalizeController', mode: 'sync', publishers: ['FinalizeController'], subscribers: [], validate: anyPayload },
  'sync:stateChange': { owner: 'SyncManager', mode: 'sync', publishers: ['SyncManager'], subscribers: [], validate: anyPayload },
  'composition:resized': { owner: 'AESyncEngine', mode: 'sync', publishers: ['AESyncEngine'], subscribers: ['App'], validate: value => isObject(value) && Number.isFinite(value.width) && Number.isFinite(value.height) },
  'studio:tabChanged': { owner: 'StudioWorkspaceController', mode: 'sync', publishers: ['StudioWorkspaceController'], subscribers: ['FeatureStudios'], validate: value => isObject(value) && typeof value.tabId === 'string' },
  'studio:cameraSynced': { owner: 'StudioWorkspaceController', mode: 'sync', publishers: ['StudioWorkspaceController', 'FeatureStudios'], subscribers: ['FeatureStudios'], validate: value => isObject(value) && Number.isFinite(value.centerLat) && Number.isFinite(value.centerLng) },
  'studio:scenePrefsChanged': { owner: 'SceneContextRenderer', mode: 'sync', publishers: ['SceneContextRenderer'], subscribers: ['FeatureStudios'], validate: isObject },
  'studio:liveSyncState': { owner: 'LivePropertyPatcher', mode: 'sync', publishers: ['LivePropertyPatcher'], subscribers: ['StudioWorkspaceController', 'FeatureStudios'], validate: isObject },
  'palette:changed': { owner: 'ColorPaletteService', mode: 'sync', publishers: ['ColorPaletteService'], subscribers: ['App', 'StudioWorkspaceController', 'FeatureStudios'], validate: isObject },
  'label:profileChanged': { owner: 'LabelStyleService', mode: 'sync', publishers: ['LabelStyleService'], subscribers: ['App', 'StudioWorkspaceController', 'FeatureStudios'], validate: isObject },
  'camera-motion:applied': { owner: 'CameraMotionModal', mode: 'sync', publishers: ['CameraMotionModal'], subscribers: ['App'], validate: isObject }
});

const OpenGeoEventContracts = {
  events: OpenGeoEvents,
  catalog: OpenGeoEventCatalog,

  isKnown(event) {
    return Object.prototype.hasOwnProperty.call(OpenGeoEventCatalog, event);
  },

  get(event) {
    return OpenGeoEventCatalog[event] || null;
  },

  isValid(event, payload) {
    const definition = this.get(event);
    return !!definition && definition.validate(payload);
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = OpenGeoEventContracts;

if (typeof window !== 'undefined') {
  window.OpenGeoEvents = OpenGeoEvents;
  window.OpenGeoEventCatalog = OpenGeoEventCatalog;
  window.OpenGeoEventContracts = OpenGeoEventContracts;
}
