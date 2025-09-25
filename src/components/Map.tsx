import { createSignal, createEffect, onMount, onCleanup } from "solid-js";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { appStore } from "../stores/appStore";
import { GPXProcessor } from "../services/gpxProcessor";
import { HeatmapManager } from "../services/heatmapManager";
import type { GPXTrack } from "../types";
import type { ViewportBounds } from "../services/heatmapManager";

// Performance monitoring
const PERFORMANCE_THRESHOLDS = {
  TRACK_RENDER_MS: 100,
  HEATMAP_RENDER_MS: 200,
  MAX_TRACKS_WITHOUT_VIRTUALIZATION: 50,
};

interface MapProps {
  class?: string;
}

export function Map(props: MapProps) {
  let mapContainer!: HTMLDivElement;
  let map: maplibregl.Map;

  const [mapLoaded, setMapLoaded] = createSignal(false);
  const currentProject = appStore.currentProject;
  const selectedTracks = appStore.selectedTracks;
  const mapViewState = appStore.mapViewState;
  const appSettings = appStore.appSettings;

  let heatmapManager: HeatmapManager | null = null;
  let lastUpdateZoom = 0;
  let lastUpdateCenter: [number, number] = [0, 0];
  let lastUpdateBounds: ViewportBounds | null = null;
  let updateHeatmapTimeout: number | null = null;

  // Performance monitoring
  let isRenderingTracks = false;
  let isRenderingHeatmap = false;
  let lastRenderStats = { trackCount: 0, renderTime: 0, heatmapTime: 0 };

  // Track sources and layers that have been added to the map
  const trackSources = new Set<string>();
  const trackLayers = new Set<string>();
  const heatmapSource = "heatmap-source";
  const heatmapLayer = "heatmap-layer";

  // Track visibility management for performance
  let trackRenderTimeout: number | null = null;

  const getMapStyle = (isDark: boolean): string => {
    if (isDark) {
      return "https://tiles.stadiamaps.com/styles/alidade_smooth_dark.json";
    } else {
      return "https://tiles.stadiamaps.com/styles/osm_bright.json";
    }
  };

  onMount(() => {
    const settings = appSettings();
    const isDark = settings.theme === "dark" || (settings.theme === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);

    // Initialize the map
    map = new maplibregl.Map({
      container: mapContainer,
      style: getMapStyle(isDark),
      center: mapViewState().center,
      zoom: mapViewState().zoom,
    });

    // Add navigation controls
    map.addControl(new maplibregl.NavigationControl(), "top-right");
    map.addControl(new maplibregl.ScaleControl(), "bottom-left");

    // Add fullscreen control
    map.addControl(new maplibregl.FullscreenControl(), "top-right");

    map.on("load", () => {
      setMapLoaded(true);

      // Add heatmap source (initially empty)
      map.addSource(heatmapSource, {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: [],
        },
      });

      // Add heatmap layer optimized for line-following tracks
      map.addLayer({
        id: heatmapLayer,
        type: "heatmap",
        source: heatmapSource,
        layout: {
          visibility: "visible",
        },
        paint: {
          // Use intensity directly from points for consistent line width
          "heatmap-weight": ["interpolate", ["linear"], ["get", "intensity"], 0, 0, 1, 1],
          // Adjust intensity based on zoom for better line visibility
          "heatmap-intensity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            0.5, // Lower intensity at low zoom
            12,
            1.0, // Normal intensity at medium zoom
            16,
            1.5, // Higher intensity at high zoom
            20,
            2.0, // Maximum intensity for detailed view
          ],
          // Color scheme optimized for track visualization
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(0,0,255,0)", // Transparent blue
            0.2,
            "rgba(0,100,255,0.6)", // Light blue
            0.4,
            "rgba(0,150,255,0.8)", // Medium blue
            0.6,
            "rgba(100,200,255,0.9)", // Bright blue
            0.8,
            "rgba(255,200,0,0.9)", // Orange for high density
            1,
            "rgba(255,100,0,1)", // Red for maximum density
          ],
          // Smaller radius for sharper lines, adaptive to zoom
          "heatmap-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            8, // Small radius at low zoom
            12,
            12, // Medium radius at medium zoom
            16,
            18, // Larger radius at high zoom
            20,
            25, // Maximum radius for detailed view
          ],
          // Higher opacity for better line visibility
          "heatmap-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            0.7, // Good visibility at low zoom
            12,
            0.8, // Higher visibility at medium zoom
            16,
            0.9, // Maximum visibility at high zoom
            20,
            0.9, // Keep high visibility for detailed view
          ],
        },
      });

      // Update map view when project changes
      updateMapForProject();
    });

    // Update map view state when user interacts with map
    map.on("moveend", () => {
      const center = map.getCenter();
      const zoom = map.getZoom();
      const bounds = map.getBounds();

      appStore.updateMapViewState({
        center: [center.lng, center.lat],
        zoom,
        bounds: {
          north: bounds.getNorth(),
          south: bounds.getSouth(),
          east: bounds.getEast(),
          west: bounds.getWest(),
        },
      });
    });

    // Handle zoom changes for LOD updates
    map.on("zoomend", () => {
      updateTrackLOD();
      scheduleHeatmapUpdate("zoom");
    });

    // Handle map movement for heatmap updates
    map.on("moveend", () => {
      scheduleHeatmapUpdate("move");
    });
  });

  // Effect to update map when current project changes
  createEffect(() => {
    if (mapLoaded()) {
      updateMapForProject();
    }
  });

  // Effect to update track visibility when selection changes
  createEffect(() => {
    if (mapLoaded()) {
      updateTrackVisibility();
    }
  });

  // Effect to update map view when mapViewState changes externally
  createEffect(() => {
    if (mapLoaded() && map) {
      const state = mapViewState();
      const currentCenter = map.getCenter();
      const currentZoom = map.getZoom();

      // Only update if there's a significant difference to avoid infinite loops
      const centerDiff = Math.abs(currentCenter.lng - state.center[0]) + Math.abs(currentCenter.lat - state.center[1]);
      const zoomDiff = Math.abs(currentZoom - state.zoom);

      if (centerDiff > 0.001 || zoomDiff > 0.1) {
        map.flyTo({
          center: state.center,
          zoom: state.zoom,
          duration: 1000,
        });
      }
    }
  });

  // Effect to handle heatmap settings changes
  createEffect(() => {
    if (mapLoaded()) {
      const settings = appSettings();
      const project = currentProject();

      if (!settings.heatmapEnabled) {
        // Clear heatmap when disabled
        if (map.getSource(heatmapSource)) {
          (map.getSource(heatmapSource) as maplibregl.GeoJSONSource).setData({
            type: "FeatureCollection",
            features: [],
          });
        }
        heatmapManager = null;
      } else if (project && project.tracks.length > 0) {
        // Update or recreate heatmap manager when settings change
        updateMapForProject();
      }
    }
  });

  // Effect to handle theme changes
  createEffect(() => {
    if (mapLoaded()) {
      const settings = appSettings();
      const isDark = settings.theme === "dark" || (settings.theme === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);

      try {
        map.setStyle(getMapStyle(isDark));

        // Re-add layers after style change
        map.once("styledata", () => {
          // Re-add heatmap source and layer
          map.addSource(heatmapSource, {
            type: "geojson",
            data: {
              type: "FeatureCollection",
              features: [],
            },
          });

          // Add heatmap layer optimized for line-following tracks
          map.addLayer({
            id: heatmapLayer,
            type: "heatmap",
            source: heatmapSource,
            layout: {
              visibility: "visible",
            },
            paint: {
              // Use intensity directly from points for consistent line width
              "heatmap-weight": ["interpolate", ["linear"], ["get", "intensity"], 0, 0, 1, 1],
              // Adjust intensity based on zoom for better line visibility
              "heatmap-intensity": [
                "interpolate",
                ["linear"],
                ["zoom"],
                8,
                0.5, // Lower intensity at low zoom
                12,
                1.0, // Normal intensity at medium zoom
                16,
                1.5, // Higher intensity at high zoom
                20,
                2.0, // Maximum intensity for detailed view
              ],
              // Color scheme optimized for track visualization
              "heatmap-color": [
                "interpolate",
                ["linear"],
                ["heatmap-density"],
                0,
                "rgba(0,0,255,0)", // Transparent blue
                0.2,
                "rgba(0,100,255,0.6)", // Light blue
                0.4,
                "rgba(0,150,255,0.8)", // Medium blue
                0.6,
                "rgba(100,200,255,0.9)", // Bright blue
                0.8,
                "rgba(255,200,0,0.9)", // Orange for high density
                1,
                "rgba(255,100,0,1)", // Red for maximum density
              ],
              // Smaller radius for sharper lines, adaptive to zoom
              "heatmap-radius": [
                "interpolate",
                ["linear"],
                ["zoom"],
                8,
                8, // Small radius at low zoom
                12,
                12, // Medium radius at medium zoom
                16,
                18, // Larger radius at high zoom
                20,
                25, // Maximum radius for detailed view
              ],
              // Higher opacity for better line visibility
              "heatmap-opacity": [
                "interpolate",
                ["linear"],
                ["zoom"],
                8,
                0.7, // Good visibility at low zoom
                12,
                0.8, // Higher visibility at medium zoom
                16,
                0.9, // Maximum visibility at high zoom
                20,
                0.9, // Keep high visibility for detailed view
              ],
            },
          });

          // Re-initialize tracks and heatmap
          const project = currentProject();
          if (project) {
            updateMapForProject();
          }
        });
      } catch (error) {
        console.error("Error changing map style:", error);
      }
    }
  });

  const updateMapForProject = () => {
    const project = currentProject();
    const settings = appSettings();

    if (!project) {
      clearAllLayers();
      heatmapManager = null;
      return;
    }

    console.log(`Updating map for project: ${project.name} with ${project.tracks.length} tracks`);

    // Initialize or update heatmap manager with settings-based configuration
    if (settings.heatmapEnabled && !heatmapManager) {
      const performanceConfig = settings.heatmapPerformanceMode
        ? {
            baseGridSize: 0.001, // Larger grid for better performance
            sampleInterval: 50, // Fewer samples for better performance
            smoothingRadius: 0.002, // Larger smoothing radius
            viewportBuffer: 0.2, // Smaller buffer for better performance
            minZoomForDetail: 8, // Lower zoom threshold for performance
            maxPointsPerViewport: 25000, // Fewer points for performance
            heatmapWidth: settings.heatmapWidth,
          }
        : {
            baseGridSize: 0.0005,
            sampleInterval: 25,
            smoothingRadius: 0.001,
            viewportBuffer: 0.3,
            minZoomForDetail: 10, // Higher zoom threshold for quality
            maxPointsPerViewport: 50000, // More points for quality
            heatmapWidth: settings.heatmapWidth,
          };

      heatmapManager = new HeatmapManager(performanceConfig);
    }

    // Update heatmap configuration if settings changed
    if (settings.heatmapEnabled && heatmapManager) {
      heatmapManager.updateConfig({
        heatmapWidth: settings.heatmapWidth,
        minZoomForDetail: settings.heatmapPerformanceMode ? 8 : 10,
        maxPointsPerViewport: settings.heatmapPerformanceMode ? 25000 : 50000,
      });
    }

    // Update heatmap manager with current tracks if enabled
    if (settings.heatmapEnabled && heatmapManager) {
      heatmapManager.updateTracks(project.tracks);
      updateDynamicHeatmap();
    }

    // Add/update track layers with performance optimization
    updateTrackLayersOptimized(project.tracks);
  };

  const updateDynamicHeatmap = () => {
    const settings = appSettings();

    if (!settings.heatmapEnabled || !heatmapManager || !map.getSource(heatmapSource) || isRenderingHeatmap) {
      return;
    }

    isRenderingHeatmap = true;
    const heatmapStartTime = performance.now();

    const zoomLevel = map.getZoom();
    const bounds = map.getBounds();

    const viewport: ViewportBounds = {
      north: bounds.getNorth(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      west: bounds.getWest(),
    };

    try {
      // Get heatmap data for current zoom and viewport
      const heatmapPoints = heatmapManager.getHeatmapForView(zoomLevel, viewport);

      const heatmapRenderTime = performance.now() - heatmapStartTime;
      lastRenderStats.heatmapTime = heatmapRenderTime;

      if (heatmapRenderTime > PERFORMANCE_THRESHOLDS.HEATMAP_RENDER_MS) {
        console.warn(`🐌 Slow heatmap render: ${heatmapRenderTime.toFixed(1)}ms for ${heatmapPoints.length} points`);
      }

      console.log(
        `🗺️  Dynamic heatmap rendered: zoom ${zoomLevel.toFixed(1)}, ${heatmapPoints.length} points in ${heatmapRenderTime.toFixed(1)}ms, viewport: ${viewport.west.toFixed(3)},${viewport.south.toFixed(3)} to ${viewport.east.toFixed(3)},${viewport.north.toFixed(3)} [${settings.heatmapPerformanceMode ? "PERF" : "QUALITY"} mode, width: ${settings.heatmapWidth}m]`,
      );

      const features = heatmapPoints.map((point) => ({
        type: "Feature" as const,
        geometry: {
          type: "Point" as const,
          coordinates: [point.lng, point.lat],
        },
        properties: {
          intensity: Math.max(0.1, point.intensity),
          trackId: point.trackId,
          segmentId: point.segmentId,
        },
      }));

      (map.getSource(heatmapSource) as maplibregl.GeoJSONSource).setData({
        type: "FeatureCollection",
        features,
      });

      const center = map.getCenter();
      lastUpdateZoom = zoomLevel;
      lastUpdateCenter = [center.lng, center.lat];
      lastUpdateBounds = viewport;
    } catch (error) {
      console.error("Heatmap rendering error:", error);
    } finally {
      isRenderingHeatmap = false;
    }
  };

  const scheduleHeatmapUpdate = (reason: "zoom" | "move" = "move") => {
    const project = currentProject();
    const settings = appSettings();
    if (!project || !settings.heatmapEnabled || isRenderingHeatmap) return;

    // Clear existing timeout
    if (updateHeatmapTimeout) {
      clearTimeout(updateHeatmapTimeout);
    }

    // Performance-based debounce times
    const baseDebounceTime = reason === "zoom" ? 150 : 200;
    const performanceMultiplier = lastRenderStats.heatmapTime > PERFORMANCE_THRESHOLDS.HEATMAP_RENDER_MS ? 2 : 1;
    const debounceTime = baseDebounceTime * performanceMultiplier;

    // Schedule update with debouncing
    updateHeatmapTimeout = window.setTimeout(() => {
      const currentZoom = map.getZoom();
      const currentCenter = map.getCenter();
      const currentBounds = map.getBounds();

      // Check if update is needed
      const zoomChanged = Math.abs(currentZoom - lastUpdateZoom) > 0.3;
      const centerChanged = lastUpdateCenter && (Math.abs(currentCenter.lng - lastUpdateCenter[0]) > 0.001 || Math.abs(currentCenter.lat - lastUpdateCenter[1]) > 0.001);

      // Check if viewport moved significantly
      let viewportChanged = false;
      if (lastUpdateBounds) {
        const latThreshold = 0.0005; // ~50m at equator
        const lngThreshold = 0.0005;

        const boundsChanged =
          Math.abs(currentBounds.getNorth() - lastUpdateBounds.north) > latThreshold ||
          Math.abs(currentBounds.getSouth() - lastUpdateBounds.south) > latThreshold ||
          Math.abs(currentBounds.getEast() - lastUpdateBounds.east) > lngThreshold ||
          Math.abs(currentBounds.getWest() - lastUpdateBounds.west) > lngThreshold;
        viewportChanged = boundsChanged;
      }

      // Get current project for track count logging
      const currentProj = currentProject();

      // Update if conditions are met
      if (reason === "zoom" && zoomChanged) {
        console.log(`🔥 Heatmap update: zoom ${lastUpdateZoom.toFixed(1)} → ${currentZoom.toFixed(1)} (tracks: ${currentProj?.tracks.length || 0})`);
        updateDynamicHeatmap();

        // Re-render tracks with virtualization on significant zoom changes
        if (currentProj && currentProj.tracks.length > PERFORMANCE_THRESHOLDS.MAX_TRACKS_WITHOUT_VIRTUALIZATION) {
          updateTrackLayersOptimized(currentProj.tracks);
        }
      } else if (reason === "move" && (centerChanged || viewportChanged || !lastUpdateBounds)) {
        console.log(`🔥 Heatmap update: viewport moved (tracks: ${currentProj?.tracks.length || 0})`);
        updateDynamicHeatmap();

        // Re-render tracks for viewport changes in virtualization mode
        if (currentProj && currentProj.tracks.length > PERFORMANCE_THRESHOLDS.MAX_TRACKS_WITHOUT_VIRTUALIZATION) {
          updateTrackLayersOptimized(currentProj.tracks);
        }
      }

      updateHeatmapTimeout = null;
    }, debounceTime);
  };

  const updateTrackLayersOptimized = (tracks: GPXTrack[]) => {
    if (isRenderingTracks) {
      console.log("⏳ Track rendering in progress, skipping update");
      return;
    }

    isRenderingTracks = true;
    const renderStartTime = performance.now();

    try {
      // For large datasets, use viewport-based culling and virtualization
      const shouldUseVirtualization = tracks.length > PERFORMANCE_THRESHOLDS.MAX_TRACKS_WITHOUT_VIRTUALIZATION;

      if (shouldUseVirtualization) {
        console.log(`🚀 Using track virtualization for ${tracks.length} tracks`);
        updateTrackLayersVirtualized(tracks);
      } else {
        updateTrackLayersStandard(tracks);
      }

      const renderTime = performance.now() - renderStartTime;
      lastRenderStats = { trackCount: tracks.length, renderTime, heatmapTime: lastRenderStats.heatmapTime };

      if (renderTime > PERFORMANCE_THRESHOLDS.TRACK_RENDER_MS) {
        console.warn(`🐌 Slow track render: ${renderTime.toFixed(1)}ms for ${tracks.length} tracks`);
      } else {
        console.log(`✅ Rendered ${tracks.length} tracks in ${renderTime.toFixed(1)}ms`);
      }

      // Update LOD for current zoom level
      updateTrackLOD();
    } catch (error) {
      console.error("Track rendering error:", error);
    } finally {
      isRenderingTracks = false;
    }
  };

  const updateTrackLayersStandard = (tracks: GPXTrack[]) => {
    // Remove existing track layers and sources
    clearTrackLayers();

    // Add new track layers
    tracks.forEach((track, index) => {
      addTrackToMap(track, index);
    });
  };

  const updateTrackLayersVirtualized = (tracks: GPXTrack[]) => {
    // Clear existing layers
    clearTrackLayers();

    // Get current viewport bounds
    const bounds = map.getBounds();
    const viewport = {
      north: bounds.getNorth(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      west: bounds.getWest(),
    };

    // Filter tracks that intersect with current viewport (with buffer)
    const viewportTracks = tracks.filter((track) => {
      const trackBounds = track.bounds;
      if (!trackBounds) return true; // Include tracks without bounds to be safe

      // Check if track bounds intersect viewport (with 20% buffer)
      const latBuffer = (viewport.north - viewport.south) * 0.2;
      const lngBuffer = (viewport.east - viewport.west) * 0.2;

      return !(
        trackBounds.east < viewport.west - lngBuffer ||
        trackBounds.west > viewport.east + lngBuffer ||
        trackBounds.north < viewport.south - latBuffer ||
        trackBounds.south > viewport.north + latBuffer
      );
    });

    console.log(`🎯 Viewport culling: ${viewportTracks.length}/${tracks.length} tracks visible`);

    // Render only visible tracks with staggered loading for performance
    const renderBatchSize = 10;
    let batchIndex = 0;

    const renderNextBatch = () => {
      const startIdx = batchIndex * renderBatchSize;
      const endIdx = Math.min(startIdx + renderBatchSize, viewportTracks.length);

      for (let i = startIdx; i < endIdx; i++) {
        addTrackToMap(viewportTracks[i], i);
      }

      batchIndex++;

      if (endIdx < viewportTracks.length) {
        // Schedule next batch
        if (trackRenderTimeout) clearTimeout(trackRenderTimeout);
        trackRenderTimeout = window.setTimeout(renderNextBatch, 16); // ~60fps
      }
    };

    renderNextBatch();
  };

  const addTrackToMap = (track: GPXTrack, index: number) => {
    const sourceId = `track-${track.id}`;
    const layerId = `track-layer-${track.id}`;

    // Get appropriate LOD level for current zoom with fallback
    const currentZoom = map.getZoom();
    const lodLevel = GPXProcessor.getLODLevel(currentZoom);
    let lodData = track.lodLevels?.[lodLevel];

    // Fallback if LOD data is missing
    if (!lodData) {
      console.warn(`LOD level ${lodLevel} not found for track ${track.name}, using fallback`);

      // Try to find any available LOD level
      lodData = track.lodLevels?.[0] || track.lodLevels?.[track.lodLevels.length - 1];

      // If still no LOD data, create fallback from track points
      if (!lodData && track.trackPoints && track.trackPoints.length > 0) {
        const coordinates = track.trackPoints.map((point) => [point.lng, point.lat]);
        lodData = {
          zoomLevel: currentZoom,
          simplificationTolerance: 0,
          points: track.trackPoints.map((p) => ({ lat: p.lat, lng: p.lng, elevation: p.elevation, time: p.time })),
          lineString: {
            type: "LineString",
            coordinates,
          },
        };
      }

      // If we still don't have data, skip this track
      if (!lodData) {
        console.error(`Cannot render track ${track.name}: no valid geometry data`);
        return;
      }
    }

    // Add source
    map.addSource(sourceId, {
      type: "geojson",
      data: {
        type: "Feature",
        geometry: lodData.lineString,
        properties: {
          trackId: track.id,
          name: track.name,
        },
      },
      lineMetrics: true,
    });

    // Add layer with color based on track index
    const colors = ["#FF6B6B", "#4ECDC4", "#45B7D1", "#96CEB4", "#FFEECA", "#DDA0DD", "#98D8C8", "#F7DC6F", "#BB8FCE", "#85C1E9"];
    const color = colors[index % colors.length];

    map.addLayer({
      id: layerId,
      type: "line",
      source: sourceId,
      layout: {
        "line-join": "round",
        "line-cap": "round",
      },
      paint: {
        "line-color": color,
        "line-width": ["interpolate", ["linear"], ["zoom"], 5, 2, 10, 3, 15, 5],
        "line-opacity": 0.8,
      },
    });

    // Add click handler for track info
    map.on("click", layerId, (e) => {
      if (e.features && e.features[0]) {
        const coordinates = e.lngLat;

        new maplibregl.Popup()
          .setLngLat(coordinates)
          .setHTML(
            `
            <div>
              <h3>${track.name}</h3>
              <p><strong>Distance:</strong> ${(track.totalDistance / 1000).toFixed(2)} km</p>
              <p><strong>Elevation Gain:</strong> ${track.totalElevationGain.toFixed(0)} m</p>
              ${track.totalTime ? `<p><strong>Duration:</strong> ${formatDuration(track.totalTime)}</p>` : ""}
            </div>
          `,
          )
          .addTo(map);
      }
    });

    // Change cursor on hover
    map.on("mouseenter", layerId, () => {
      map.getCanvas().style.cursor = "pointer";
    });

    map.on("mouseleave", layerId, () => {
      map.getCanvas().style.cursor = "";
    });

    trackSources.add(sourceId);
    trackLayers.add(layerId);
  };

  const updateTrackLOD = () => {
    const project = currentProject();
    if (!project) return;

    const currentZoom = map.getZoom();
    const lodLevel = GPXProcessor.getLODLevel(currentZoom);

    project.tracks.forEach((track) => {
      const sourceId = `track-${track.id}`;
      const source = map.getSource(sourceId) as maplibregl.GeoJSONSource;

      if (source) {
        let lodData = track.lodLevels?.[lodLevel];

        // Fallback if LOD data is missing
        if (!lodData) {
          lodData = track.lodLevels?.[0] || track.lodLevels?.[track.lodLevels.length - 1];

          // Create fallback from track points if needed
          if (!lodData && track.trackPoints && track.trackPoints.length > 0) {
            const coordinates = track.trackPoints.map((point) => [point.lng, point.lat]);
            lodData = {
              zoomLevel: currentZoom,
              simplificationTolerance: 0,
              points: track.trackPoints.map((p) => ({ lat: p.lat, lng: p.lng, elevation: p.elevation, time: p.time })),
              lineString: {
                type: "LineString",
                coordinates,
              },
            };
          }
        }

        if (lodData) {
          source.setData({
            type: "Feature",
            geometry: lodData.lineString,
            properties: {
              trackId: track.id,
              name: track.name,
            },
          });
        }
      }
    });
  };

  const updateTrackVisibility = () => {
    const selected = selectedTracks();
    const project = currentProject();

    if (!project) return;

    project.tracks.forEach((track) => {
      const layerId = `track-layer-${track.id}`;
      if (map.getLayer(layerId)) {
        const isVisible = selected.length === 0 || selected.includes(track.id);
        map.setLayoutProperty(layerId, "visibility", isVisible ? "visible" : "none");
      }
    });
  };

  const clearTrackLayers = () => {
    trackLayers.forEach((layerId) => {
      if (map.getLayer(layerId)) {
        map.removeLayer(layerId);
      }
    });

    trackSources.forEach((sourceId) => {
      if (map.getSource(sourceId)) {
        map.removeSource(sourceId);
      }
    });

    trackSources.clear();
    trackLayers.clear();
  };

  const clearAllLayers = () => {
    clearTrackLayers();

    // Clear heatmap
    if (map.getSource(heatmapSource)) {
      (map.getSource(heatmapSource) as maplibregl.GeoJSONSource).setData({
        type: "FeatureCollection",
        features: [],
      });
    }
  };

  const formatDuration = (seconds: number): string => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);

    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  };

  onCleanup(() => {
    if (updateHeatmapTimeout) {
      clearTimeout(updateHeatmapTimeout);
    }
    if (trackRenderTimeout) {
      clearTimeout(trackRenderTimeout);
    }
    if (heatmapManager) {
      heatmapManager.clear();
    }
    if (map) {
      map.remove();
    }
  });

  return (
    <div
      ref={mapContainer}
      class={`map-container ${props.class || ""}`}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
      }}
    />
  );
}
