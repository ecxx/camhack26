import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

// maplibre-gl 6 loads its worker relative to its own module URL. Vite moves the module, so name the worker file here.
maplibregl.setWorkerUrl(workerUrl);

export { maplibregl };
