// OpenGeo Vector Payload Limits & Validator (ES3)
var OPENGEO_VECTOR_LIMITS = {
  fileBytes: 25 * 1024 * 1024,
  layers: 20,
  features: 500,
  points: 100000,
  labels: 500,
  stringLength: 512,
  depth: 12
};

function opengeoVectorValidationError(code, message) {
  return { ok: false, code: code, message: message };
}

function opengeoVectorValidateTree(value, depth) {
  if (depth > OPENGEO_VECTOR_LIMITS.depth) return opengeoVectorValidationError('VECTOR_DEPTH_LIMIT', 'payload nesting exceeds ' + OPENGEO_VECTOR_LIMITS.depth + ' levels');
  if (typeof value === 'string' && value.length > OPENGEO_VECTOR_LIMITS.stringLength) return opengeoVectorValidationError('VECTOR_STRING_LIMIT', 'payload text exceeds ' + OPENGEO_VECTOR_LIMITS.stringLength + ' characters');
  if (typeof value === 'number' && !isFinite(value)) return opengeoVectorValidationError('VECTOR_NUMBER_INVALID', 'payload contains a non-finite number');
  if (!value || typeof value !== 'object') return { ok: true };
  var key;
  if ((Object.prototype.toString.call(value) === '[object Array]')) {
    for (var arrayIndex = 0; arrayIndex < value.length; arrayIndex++) {
      var itemResult = opengeoVectorValidateTree(value[arrayIndex], depth + 1);
      if (!itemResult.ok) return itemResult;
    }
  } else {
    for (key in value) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      if (String(key).length > OPENGEO_VECTOR_LIMITS.stringLength) return opengeoVectorValidationError('VECTOR_STRING_LIMIT', 'payload property name is too long');
      var propertyResult = opengeoVectorValidateTree(value[key], depth + 1);
      if (!propertyResult.ok) return propertyResult;
    }
  }
  return { ok: true };
}

function opengeoVectorValidatePayload(payload) {
  if (!payload || typeof payload !== 'object') return opengeoVectorValidationError('VECTOR_PAYLOAD_INVALID', 'vector payload must be an object');
  var treeResult = opengeoVectorValidateTree(payload, 0);
  if (!treeResult.ok) return treeResult;

  var definitions;
  if (payload.layers !== undefined) {
    if (!((Object.prototype.toString.call(payload.layers) === '[object Array]'))) return opengeoVectorValidationError('VECTOR_LAYERS_INVALID', 'layers must be an array');
    if (payload.layers.length > OPENGEO_VECTOR_LIMITS.layers) return opengeoVectorValidationError('VECTOR_LAYER_LIMIT', 'payload exceeds ' + OPENGEO_VECTOR_LIMITS.layers + ' vector layers');
    definitions = payload.layers;
  } else {
    if (!((Object.prototype.toString.call(payload.features) === '[object Array]'))) return opengeoVectorValidationError('VECTOR_FEATURES_INVALID', 'features must be an array');
    definitions = [{ id: 'legacy', title: 'VECTOR', isClosed: true, features: payload.features, fillOpacity: payload.fillOpacity, strokeOpacity: 100 }];
  }
  if (!definitions.length) return opengeoVectorValidationError('VECTOR_LAYERS_EMPTY', 'payload has no vector layers');

  var featureCount = 0;
  var pointCount = 0;
  for (var layerIndex = 0; layerIndex < definitions.length; layerIndex++) {
    var definition = definitions[layerIndex];
    if (!definition || !((Object.prototype.toString.call(definition.features) === '[object Array]'))) return opengeoVectorValidationError('VECTOR_FEATURES_INVALID', 'every vector layer requires a features array');
    featureCount += definition.features.length;
    if (featureCount > OPENGEO_VECTOR_LIMITS.features) return opengeoVectorValidationError('VECTOR_FEATURE_LIMIT', 'payload exceeds ' + OPENGEO_VECTOR_LIMITS.features + ' features');
    for (var featureIndex = 0; featureIndex < definition.features.length; featureIndex++) {
      var feature = definition.features[featureIndex];
      if (!feature || !((Object.prototype.toString.call(feature.rings) === '[object Array]')) || !feature.rings.length) return opengeoVectorValidationError('VECTOR_RINGS_INVALID', 'every vector feature requires at least one ring');
      for (var ringIndex = 0; ringIndex < feature.rings.length; ringIndex++) {
        var ring = feature.rings[ringIndex];
        if (!((Object.prototype.toString.call(ring) === '[object Array]')) || ring.length < 2) return opengeoVectorValidationError('VECTOR_RING_TOO_SHORT', 'every vector ring requires at least two points');
        pointCount += ring.length;
        if (pointCount > OPENGEO_VECTOR_LIMITS.points) return opengeoVectorValidationError('VECTOR_POINT_LIMIT', 'payload exceeds ' + OPENGEO_VECTOR_LIMITS.points + ' points');
        for (var pointIndex = 0; pointIndex < ring.length; pointIndex++) {
          var point = ring[pointIndex];
          if (!((Object.prototype.toString.call(point) === '[object Array]')) || point.length < 2 || typeof point[0] !== 'number' || typeof point[1] !== 'number' || !isFinite(point[0]) || !isFinite(point[1])) {
            return opengeoVectorValidationError('VECTOR_POINT_INVALID', 'every vector point requires two finite numbers');
          }
        }
      }
    }
  }

  var labels = payload.labels === undefined ? [] : payload.labels;
  if (!((Object.prototype.toString.call(labels) === '[object Array]')) || labels.length > OPENGEO_VECTOR_LIMITS.labels) return opengeoVectorValidationError('VECTOR_LABEL_LIMIT', 'payload labels are invalid or exceed ' + OPENGEO_VECTOR_LIMITS.labels);
  for (var labelIndex = 0; labelIndex < labels.length; labelIndex++) {
    var label = labels[labelIndex];
    if (!label || typeof label.name !== 'string' || !((Object.prototype.toString.call(label.point) === '[object Array]')) || label.point.length < 2 ||
        typeof label.point[0] !== 'number' || typeof label.point[1] !== 'number' || !isFinite(label.point[0]) || !isFinite(label.point[1])) {
      return opengeoVectorValidationError('VECTOR_LABEL_INVALID', 'every vector label requires a name and two finite point values');
    }
  }
  return { ok: true, definitions: definitions, labels: labels, featureCount: featureCount, pointCount: pointCount };
}

function opengeoVectorReadPayload(filePath) {
  var file = new File(filePath);
  if (!opengeoIsManagedPayloadFile(file)) return opengeoVectorValidationError('VECTOR_FILE_PATH', 'payload file is outside OpenGeo managed temporary storage');
  if (!file.exists) return opengeoVectorValidationError('VECTOR_FILE_MISSING', 'temp file was not found');
  if (file.length > OPENGEO_VECTOR_LIMITS.fileBytes) return opengeoVectorValidationError('VECTOR_FILE_LIMIT', 'vector payload exceeds the 25 MB limit');
  file.encoding = 'UTF-8';
  if (!file.open('r')) return opengeoVectorValidationError('VECTOR_FILE_READ', 'vector payload could not be opened');
  var raw = '';
  try {
    raw = file.read();
  } catch (readError) {
    return opengeoVectorValidationError('VECTOR_FILE_READ', 'vector payload could not be read');
  } finally {
    try { file.close(); } catch (closeErr) {}
  }
  var payload = null;
  try { payload = JSON.parse(raw); } catch (parseError) {
    return opengeoVectorValidationError('VECTOR_PARSE_ERROR', 'vector payload contains invalid JSON');
  }
  var validation = opengeoVectorValidatePayload(payload);
  if (!validation.ok) return validation;
  validation.payload = payload;
  return validation;
}

