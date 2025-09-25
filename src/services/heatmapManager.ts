import type { GPXTrack } from "../types";
import KDBush from "kdbush";

export interface HeatmapPoint {
  lat: number;
  lng: number;
  intensity: number;
  segmentId: string;
  trackId: string;
}

export interface HeatmapConfig {
  baseGridSize: number; // Base grid size in degrees (will be adjusted by zoom)
  minIntensity: number; // Minimum intensity to include in heatmap
  maxIntensity: number; // Maximum intensity (for normalization)
  smoothingRadius: number; // Radius for intensity smoothing
  sampleInterval: number; // Distance between samples along segments (meters)
  viewportBuffer: number; // Buffer around viewport as fraction of viewport size (0.2 = 20% buffer)
  minZoomForDetail: number; // Minimum zoom level to generate detailed heatmaps
  maxPointsPerViewport: number; // Maximum points to process per viewport
  heatmapWidth: number; // Width of heatmap lines in meters
}

export interface ViewportBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

interface CachedHeatmap {
  viewport: ViewportBounds;
  zoomLevel: number;
  points: HeatmapPoint[];
  timestamp: number;
}

interface TrackSpatialIndex {
  trackId: string;
  spatialIndex: KDBush;
  points: Array<{
    lat: number;
    lng: number;
    elevation?: number;
    time?: Date;
    index: number;
  }>;
}

export class HeatmapManager {
  private static readonly DEFAULT_CONFIG: HeatmapConfig = {
    baseGridSize: 0.001, // ~100m at equator
    minIntensity: 0.1,
    maxIntensity: 1.0,
    smoothingRadius: 0.0015, // ~150m at equator
    sampleInterval: 30, // 30 meters between samples
    viewportBuffer: 0.4, // 40% buffer around viewport
    minZoomForDetail: 10, // Only generate detailed heatmaps at zoom 10+
    maxPointsPerViewport: 50000, // Limit processing to 50k points per viewport
    heatmapWidth: 50, // 50 meters width for heatmap lines
  };

  private config: HeatmapConfig;
  private trackIndices: TrackSpatialIndex[] = [];
  private heatmapCache: Map<string, CachedHeatmap> = new Map();
  private readonly CACHE_TTL = 30000; // 30 seconds cache TTL
  private readonly MAX_CACHE_SIZE = 10; // Keep max 10 cached heatmaps

  constructor(config: Partial<HeatmapConfig> = {}) {
    this.config = { ...HeatmapManager.DEFAULT_CONFIG, ...config };
  }

  /**
   * Update configuration
   */
  public updateConfig(newConfig: Partial<HeatmapConfig>): void {
    this.config = { ...this.config, ...newConfig };
    // Clear cache when config changes
    this.heatmapCache.clear();
  }

  /**
   * Update tracks and build spatial indices
   */
  public updateTracks(tracks: GPXTrack[]): void {
    console.log(`🔄 Building spatial indices for ${tracks.length} tracks...`);
    const startTime = performance.now();

    this.trackIndices = [];
    this.heatmapCache.clear();

    for (const track of tracks) {
      if (track.trackPoints.length === 0) continue;

      const points = track.trackPoints.map((point, index) => ({
        lat: point.lat,
        lng: point.lng,
        elevation: point.elevation,
        time: point.time,
        index,
      }));

      const spatialIndex = new KDBush(points.length);
      for (const point of points) {
        spatialIndex.add(point.lng, point.lat);
      }
      spatialIndex.finish();

      this.trackIndices.push({
        trackId: track.id,
        spatialIndex,
        points,
      });
    }

    const duration = performance.now() - startTime;
    console.log(`✅ Built spatial indices for ${tracks.length} tracks in ${duration.toFixed(1)}ms`);
  }

  /**
   * Get heatmap data for specific zoom level and viewport (lazy generation)
   */
  public getHeatmapForView(zoomLevel: number, viewport?: ViewportBounds): HeatmapPoint[] {
    // Skip heatmap generation for low zoom levels (performance optimization)
    if (zoomLevel < this.config.minZoomForDetail) {
      console.log(`⏭️  Skipping heatmap generation at zoom ${zoomLevel.toFixed(1)} (below minimum ${this.config.minZoomForDetail})`);
      return [];
    }

    if (!viewport) {
      // For full world view, return empty to avoid performance issues
      return [];
    }

    // Check cache first
    const cacheKey = this.getCacheKey(zoomLevel, viewport);
    const cached = this.heatmapCache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL) {
      console.log(`💾 Using cached heatmap for zoom ${zoomLevel.toFixed(1)}`);
      return cached.points;
    }

    // Generate heatmap on-demand
    const startTime = performance.now();
    const points = this.generateHeatmapForViewport(zoomLevel, viewport);
    const duration = performance.now() - startTime;

    console.log(
      `🔥 Generated heatmap: zoom ${zoomLevel.toFixed(1)}, ${points.length} points in ${duration.toFixed(1)}ms, viewport: ${viewport.west.toFixed(3)},${viewport.south.toFixed(3)} to ${viewport.east.toFixed(3)},${viewport.north.toFixed(3)}`,
    );

    // Cache the result
    this.cacheHeatmap(cacheKey, { viewport, zoomLevel, points, timestamp: Date.now() });

    return points;
  }

  /**
   * Generate heatmap for specific viewport
   */
  private generateHeatmapForViewport(zoomLevel: number, viewport: ViewportBounds): HeatmapPoint[] {
    // Add buffer to viewport to avoid edge artifacts
    const bufferedViewport = this.addViewportBuffer(viewport);

    // Query tracks within viewport using spatial indices
    const viewportPoints = this.queryTracksInViewport(bufferedViewport);

    // If too many points, sample them down
    const sampledPoints = this.samplePointsForPerformance(viewportPoints);

    // Calculate grid size based on zoom level and heatmap width
    const gridSize = this.calculateGridSizeForZoom(zoomLevel);

    // Generate heatmap points directly along track lines
    const heatmapPoints = this.sampleAlongSegments(sampledPoints, gridSize);

    // Apply light spatial smoothing to blend overlapping tracks
    const smoothedPoints = this.applySpatialSmoothing(heatmapPoints, gridSize);

    return smoothedPoints;
  }

  /**
   * Query tracks within viewport using spatial indices
   */
  private queryTracksInViewport(viewport: ViewportBounds): Array<{
    lat: number;
    lng: number;
    trackId: string;
    segmentIndex: number;
  }> {
    const viewportPoints: Array<{
      lat: number;
      lng: number;
      trackId: string;
      segmentIndex: number;
    }> = [];

    for (const trackIndex of this.trackIndices) {
      // Use spatial index to quickly find points in viewport
      const pointIndices = trackIndex.spatialIndex.range(viewport.west, viewport.south, viewport.east, viewport.north);

      for (const pointIndex of pointIndices) {
        const point = trackIndex.points[pointIndex];
        viewportPoints.push({
          lat: point.lat,
          lng: point.lng,
          trackId: trackIndex.trackId,
          segmentIndex: point.index,
        });
      }
    }

    return viewportPoints;
  }

  /**
   * Sample points if there are too many for performance
   */
  private samplePointsForPerformance(
    points: Array<{
      lat: number;
      lng: number;
      trackId: string;
      segmentIndex: number;
    }>,
  ): Array<{
    lat: number;
    lng: number;
    trackId: string;
    segmentIndex: number;
  }> {
    if (points.length <= this.config.maxPointsPerViewport) {
      return points;
    }

    // Sample points evenly
    const step = Math.ceil(points.length / this.config.maxPointsPerViewport);
    const sampled = points.filter((_, i) => i % step === 0);

    console.log(`🎯 Sampled ${sampled.length} from ${points.length} points for performance`);
    return sampled;
  }

  /**
   * Generate heatmap points directly along track lines
   */
  private sampleAlongSegments(
    points: Array<{
      lat: number;
      lng: number;
      trackId: string;
      segmentIndex: number;
    }>,
    _gridSize: number,
  ): HeatmapPoint[] {
    const heatmapPoints: HeatmapPoint[] = [];

    // Group points by track for proper line sampling
    const pointsByTrack = new Map<string, typeof points>();
    for (const point of points) {
      if (!pointsByTrack.has(point.trackId)) {
        pointsByTrack.set(point.trackId, []);
      }
      pointsByTrack.get(point.trackId)!.push(point);
    }

    for (const [trackId, trackPoints] of pointsByTrack) {
      // Sort points by segment index to maintain track order
      trackPoints.sort((a, b) => a.segmentIndex - b.segmentIndex);

      if (trackPoints.length < 2) continue;

      // Generate heatmap points along the track line
      for (let i = 0; i < trackPoints.length - 1; i++) {
        const startPoint = trackPoints[i];
        const endPoint = trackPoints[i + 1];

        // Calculate segment distance in meters
        const segmentDistance = this.haversineDistance(startPoint.lat, startPoint.lng, endPoint.lat, endPoint.lng);

        if (segmentDistance < 1) continue; // Skip very short segments

        // Sample points along the line segment
        const sampleDistanceMeters = Math.max(5, this.config.heatmapWidth / 4); // Quarter width for good coverage
        const numSamples = Math.max(2, Math.ceil(segmentDistance / sampleDistanceMeters));

        // Create heatmap points along the line with width
        for (let j = 0; j < numSamples; j++) {
          const t = j / (numSamples - 1); // 0 to 1
          const centerLat = startPoint.lat + t * (endPoint.lat - startPoint.lat);
          const centerLng = startPoint.lng + t * (endPoint.lng - startPoint.lng);

          // Calculate perpendicular direction for line width
          const deltaLat = endPoint.lat - startPoint.lat;
          const deltaLng = endPoint.lng - startPoint.lng;
          const segmentLength = Math.sqrt(deltaLat * deltaLat + deltaLng * deltaLng);

          if (segmentLength > 0) {
            // Normalized perpendicular vector
            const perpLat = -deltaLng / segmentLength;
            const perpLng = deltaLat / segmentLength;

            // Convert heatmap width from meters to degrees (approximate)
            const widthInDegrees = this.config.heatmapWidth / 2 / 111000; // Half width on each side

            // Create points across the line width
            const numWidthPoints = Math.max(3, Math.floor(this.config.heatmapWidth / 20)); // More points for wider lines

            for (let w = 0; w < numWidthPoints; w++) {
              const widthT = (w / (numWidthPoints - 1)) * 2 - 1; // -1 to 1
              const offsetLat = perpLat * widthInDegrees * widthT;
              const offsetLng = perpLng * widthInDegrees * widthT;

              // Calculate intensity based on distance from center line
              const distanceFromCenter = Math.abs(widthT);
              const intensity = Math.max(0.1, 1 - Math.pow(distanceFromCenter, 2)); // Quadratic falloff

              heatmapPoints.push({
                lat: centerLat + offsetLat,
                lng: centerLng + offsetLng,
                intensity,
                trackId,
                segmentId: `${trackId}-${i}`,
              });
            }
          }
        }
      }
    }

    console.log(`🎯 Generated ${heatmapPoints.length} heatmap points along track lines (${this.config.heatmapWidth}m width)`);
    return heatmapPoints;
  }

  /**
   * Skip grid aggregation and return points directly
   */

  /**
   * Apply spatial smoothing to create smoother line-following heatmap
   */
  private applySpatialSmoothing(points: HeatmapPoint[], _gridSize: number): HeatmapPoint[] {
    // For line-following heatmaps, minimal smoothing to preserve line definition
    // Only blend overlapping tracks, don't blur individual tracks
    if (points.length === 0) return points;

    // Group points by location for intensity blending
    const locationGroups = new Map<string, HeatmapPoint[]>();
    const precision = 6; // 6 decimal places for grouping nearby points

    for (const point of points) {
      const locationKey = `${point.lat.toFixed(precision)},${point.lng.toFixed(precision)}`;
      if (!locationGroups.has(locationKey)) {
        locationGroups.set(locationKey, []);
      }
      locationGroups.get(locationKey)!.push(point);
    }

    const blendedPoints: HeatmapPoint[] = [];

    for (const [, groupPoints] of locationGroups) {
      if (groupPoints.length === 1) {
        // Single point, no blending needed
        blendedPoints.push(groupPoints[0]);
      } else {
        // Multiple tracks at same location - blend intensities
        const avgLat = groupPoints.reduce((sum, p) => sum + p.lat, 0) / groupPoints.length;
        const avgLng = groupPoints.reduce((sum, p) => sum + p.lng, 0) / groupPoints.length;
        const totalIntensity = groupPoints.reduce((sum, p) => sum + p.intensity, 0);
        const blendedIntensity = Math.min(this.config.maxIntensity, totalIntensity);

        if (blendedIntensity >= this.config.minIntensity) {
          blendedPoints.push({
            lat: avgLat,
            lng: avgLng,
            intensity: blendedIntensity,
            trackId: groupPoints[0].trackId, // Representative track
            segmentId: groupPoints[0].segmentId, // Representative segment
          });
        }
      }
    }

    return blendedPoints;
  }

  /**
   * Calculate grid size based on zoom level and heatmap width setting
   */
  private calculateGridSizeForZoom(zoomLevel: number): number {
    // Convert heatmap width from meters to degrees (approximate)
    const widthInDegrees = this.config.heatmapWidth / 111000; // ~111km per degree at equator

    // Adjust grid size based on zoom level
    // Higher zoom = smaller grid for more detail
    const zoomFactor = Math.pow(0.6, Math.max(0, zoomLevel - 10));

    return Math.max(0.00001, widthInDegrees * zoomFactor); // Minimum grid size
  }

  /**
   * Add buffer around viewport to avoid edge artifacts
   */
  private addViewportBuffer(viewport: ViewportBounds): ViewportBounds {
    const latRange = viewport.north - viewport.south;
    const lngRange = viewport.east - viewport.west;
    const buffer = this.config.viewportBuffer;

    return {
      north: viewport.north + latRange * buffer,
      south: viewport.south - latRange * buffer,
      east: viewport.east + lngRange * buffer,
      west: viewport.west - lngRange * buffer,
    };
  }

  /**
   * Generate cache key for viewport and zoom
   */
  private getCacheKey(zoomLevel: number, viewport: ViewportBounds): string {
    const roundedZoom = Math.round(zoomLevel * 2) / 2; // Round to nearest 0.5
    const precision = 3;

    return [roundedZoom, viewport.north.toFixed(precision), viewport.south.toFixed(precision), viewport.east.toFixed(precision), viewport.west.toFixed(precision)].join(",");
  }

  /**
   * Cache heatmap with size limit and TTL
   */
  private cacheHeatmap(key: string, heatmap: CachedHeatmap): void {
    // Remove expired entries
    const now = Date.now();
    for (const [cacheKey, cached] of this.heatmapCache.entries()) {
      if (now - cached.timestamp > this.CACHE_TTL) {
        this.heatmapCache.delete(cacheKey);
      }
    }

    // Remove oldest entries if cache is full
    if (this.heatmapCache.size >= this.MAX_CACHE_SIZE) {
      const oldestKey = Array.from(this.heatmapCache.entries()).sort((a, b) => a[1].timestamp - b[1].timestamp)[0][0];
      this.heatmapCache.delete(oldestKey);
    }

    this.heatmapCache.set(key, heatmap);
  }

  /**
   * Haversine distance calculation
   */
  private haversineDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000; // Earth's radius in meters
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  /**
   * Clear all cached data
   */
  public clear(): void {
    this.trackIndices = [];
    this.heatmapCache.clear();
  }

  /**
   * Get cache statistics for debugging
   */
  public getCacheStats(): { size: number; keys: string[] } {
    return {
      size: this.heatmapCache.size,
      keys: Array.from(this.heatmapCache.keys()),
    };
  }
}
