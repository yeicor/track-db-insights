import * as toGeoJSON from "@mapbox/togeojson";
import KDBush from "kdbush";
import simplify from "simplify-js";
import type { TrackPoint, SimplifiedPoint, LODLevel, GPXTrack, ProgressCallback, FileUploadResult } from "../types";

export class GPXProcessor {
  private static readonly LOD_LEVELS = [
    { zoomLevel: 0, tolerance: 0.01 }, // Very simplified for world view
    { zoomLevel: 5, tolerance: 0.005 }, // Simplified for country view
    { zoomLevel: 8, tolerance: 0.002 }, // Medium detail for region view
    { zoomLevel: 12, tolerance: 0.0005 }, // High detail for city view
    { zoomLevel: 16, tolerance: 0.0001 }, // Very high detail for street view
    { zoomLevel: 20, tolerance: 0 }, // Full resolution
  ];

  // Reduce memory usage by limiting track points for very large files
  private static readonly MAX_POINTS_PER_TRACK = 10000;

  static async processGPXFile(file: File, progressCallback?: ProgressCallback): Promise<{ result: FileUploadResult; track?: GPXTrack }> {
    try {
      progressCallback?.(0, `Reading file: ${file.name}`);

      // Read file content
      const text = await this.readFileAsText(file);
      progressCallback?.(10, "Parsing GPX data...");

      // Parse XML
      const parser = new DOMParser();
      const gpxDoc = parser.parseFromString(text, "application/xml");

      // Check for parsing errors
      const parseError = gpxDoc.querySelector("parsererror");
      if (parseError) {
        throw new Error("Invalid GPX file format");
      }

      progressCallback?.(20, "Converting to GeoJSON...");

      // Convert to GeoJSON
      const geoJson = toGeoJSON.gpx(gpxDoc);

      if (!geoJson || !geoJson.features || geoJson.features.length === 0) {
        throw new Error("No tracks found in GPX file");
      }

      // Check if any features have LineString geometry
      const hasValidTracks = geoJson.features.some(
        (feature) => feature.geometry && feature.geometry.type === "LineString" && feature.geometry.coordinates && feature.geometry.coordinates.length > 0,
      );

      if (!hasValidTracks) {
        throw new Error("GPX file contains no valid track data");
      }

      progressCallback?.(30, "Extracting track points...");

      // Extract track points
      let trackPoints = this.extractTrackPoints(geoJson);

      if (trackPoints.length === 0) {
        throw new Error("No valid track points found");
      }

      // Reduce points if too many to save storage space
      if (trackPoints.length > this.MAX_POINTS_PER_TRACK) {
        const step = Math.ceil(trackPoints.length / this.MAX_POINTS_PER_TRACK);
        trackPoints = trackPoints.filter((_, i) => i % step === 0);
        console.warn(`Large track reduced from ${trackPoints.length * step} to ${trackPoints.length} points to save storage`);
      }

      progressCallback?.(40, "Computing track statistics...");

      // Compute track statistics
      const stats = this.computeTrackStats(trackPoints);

      progressCallback?.(50, "Building spatial index...");

      // Build spatial index
      const spatialIndex = new KDBush(trackPoints.length);
      for (let i = 0; i < trackPoints.length; i++) {
        spatialIndex.add(trackPoints[i].lng, trackPoints[i].lat);
      }
      spatialIndex.finish();

      progressCallback?.(60, "Generating LOD levels...");

      // Generate LOD levels
      const lodLevels = await this.generateLODLevels(trackPoints, (progress) => progressCallback?.(60 + progress * 0.3, "Generating LOD levels..."));

      progressCallback?.(90, "Finalizing track data...");

      // Create track object
      const track: GPXTrack = {
        id: this.generateId(),
        name: this.extractTrackName(gpxDoc) || file.name.replace(".gpx", ""),
        description: this.extractTrackDescription(gpxDoc),
        originalFileName: file.name,
        uploadDate: new Date(),
        totalDistance: stats.totalDistance,
        totalElevationGain: stats.totalElevationGain,
        totalTime: stats.totalTime,
        averageSpeed: stats.averageSpeed,
        maxSpeed: stats.maxSpeed,
        minElevation: stats.minElevation,
        maxElevation: stats.maxElevation,
        trackPoints,
        lodLevels,
        geoJson: geoJson as any,
        spatialIndex,
        bounds: stats.bounds,
      };

      progressCallback?.(100, "Processing complete!");

      return {
        result: {
          success: true,
          fileName: file.name,
          trackId: track.id,
        },
        track,
      };
    } catch (error) {
      console.error("GPX processing error:", error);
      return {
        result: {
          success: false,
          fileName: file.name,
          error: error instanceof Error ? error.message : "Unknown error occurred",
        },
      };
    }
  }

  private static readFileAsText(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target?.result as string);
      reader.onerror = () => reject(new Error("Failed to read file"));
      reader.readAsText(file);
    });
  }

  private static extractTrackPoints(geoJson: any): TrackPoint[] {
    const points: TrackPoint[] = [];

    for (const feature of geoJson.features) {
      if (feature.geometry.type === "LineString") {
        const coordinates = feature.geometry.coordinates;
        const times = feature.properties?.coordinateProperties?.times || [];

        for (let i = 0; i < coordinates.length; i++) {
          const [lng, lat, elevation] = coordinates[i];
          const time = times[i] ? new Date(times[i]) : undefined;

          const point: TrackPoint = {
            lat: Math.round(lat * 1000000) / 1000000, // Reduce precision to save space
            lng: Math.round(lng * 1000000) / 1000000,
            elevation: elevation ? Math.round(elevation * 10) / 10 : undefined,
            time,
          };

          // Only add optional fields if they exist to save space
          const heartRate = feature.properties?.coordinateProperties?.heartRates?.[i];
          const cadence = feature.properties?.coordinateProperties?.cadences?.[i];
          const power = feature.properties?.coordinateProperties?.powers?.[i];
          const temperature = feature.properties?.coordinateProperties?.temperatures?.[i];
          const speed = this.calculateSpeed(coordinates, times, i);

          if (heartRate) point.heartRate = heartRate;
          if (cadence) point.cadence = cadence;
          if (power) point.power = power;
          if (temperature) point.temperature = Math.round(temperature * 10) / 10;
          if (speed) point.speed = Math.round(speed * 100) / 100;

          points.push(point);
        }
      }
    }

    return points;
  }

  private static calculateSpeed(coordinates: number[][], times: string[], index: number): number | undefined {
    if (index === 0 || !times[index] || !times[index - 1]) {
      return undefined;
    }

    const [lng1, lat1] = coordinates[index - 1];
    const [lng2, lat2] = coordinates[index];
    const time1 = new Date(times[index - 1]);
    const time2 = new Date(times[index]);

    const distance = this.haversineDistance(lat1, lng1, lat2, lng2);
    const timeDiff = (time2.getTime() - time1.getTime()) / 1000; // seconds

    return timeDiff > 0 ? distance / timeDiff : undefined; // m/s
  }

  private static haversineDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371000; // Earth's radius in meters
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private static computeTrackStats(points: TrackPoint[]) {
    if (points.length === 0) {
      throw new Error("No points to compute stats");
    }

    let totalDistance = 0;
    let totalElevationGain = 0;
    let totalTime: number | undefined;
    let maxSpeed = 0;
    let minElevation = Infinity;
    let maxElevation = -Infinity;

    // Bounds
    let north = -Infinity;
    let south = Infinity;
    let east = -Infinity;
    let west = Infinity;

    for (let i = 0; i < points.length; i++) {
      const point = points[i];

      // Update bounds
      north = Math.max(north, point.lat);
      south = Math.min(south, point.lat);
      east = Math.max(east, point.lng);
      west = Math.min(west, point.lng);

      // Calculate distance
      if (i > 0) {
        const prevPoint = points[i - 1];
        totalDistance += this.haversineDistance(prevPoint.lat, prevPoint.lng, point.lat, point.lng);

        // Calculate elevation gain
        if (point.elevation !== undefined && prevPoint.elevation !== undefined) {
          const elevationDiff = point.elevation - prevPoint.elevation;
          if (elevationDiff > 0) {
            totalElevationGain += elevationDiff;
          }
        }
      }

      // Track elevation extremes
      if (point.elevation !== undefined) {
        minElevation = Math.min(minElevation, point.elevation);
        maxElevation = Math.max(maxElevation, point.elevation);
      }

      // Track max speed
      if (point.speed !== undefined) {
        maxSpeed = Math.max(maxSpeed, point.speed);
      }
    }

    // Calculate total time and average speed
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];

    if (firstPoint.time && lastPoint.time) {
      totalTime = (lastPoint.time.getTime() - firstPoint.time.getTime()) / 1000; // seconds
    }

    const averageSpeed = totalTime ? totalDistance / totalTime : undefined;

    return {
      totalDistance,
      totalElevationGain,
      totalTime,
      averageSpeed,
      maxSpeed: maxSpeed > 0 ? maxSpeed : undefined,
      minElevation: minElevation !== Infinity ? minElevation : undefined,
      maxElevation: maxElevation !== -Infinity ? maxElevation : undefined,
      bounds: { north, south, east, west },
    };
  }

  private static async generateLODLevels(points: TrackPoint[], progressCallback?: (progress: number) => void): Promise<LODLevel[]> {
    const lodLevels: LODLevel[] = [];

    for (let i = 0; i < this.LOD_LEVELS.length; i++) {
      const { zoomLevel, tolerance } = this.LOD_LEVELS[i];

      progressCallback?.(i / this.LOD_LEVELS.length);

      let simplifiedPoints: SimplifiedPoint[];

      if (tolerance === 0) {
        // Full resolution - use all points
        simplifiedPoints = points.map((p) => ({
          lat: Math.round(p.lat * 1000000) / 1000000, // Reduce precision
          lng: Math.round(p.lng * 1000000) / 1000000,
          elevation: p.elevation ? Math.round(p.elevation * 10) / 10 : undefined,
          time: p.time,
        }));
      } else {
        // Simplify using Douglas-Peucker algorithm
        const simplified = simplify(
          points.map((p) => ({ x: p.lng, y: p.lat, elevation: p.elevation, time: p.time })),
          tolerance,
          true, // Use high quality mode
        );

        simplifiedPoints = simplified.map((p: any) => ({
          lat: Math.round(p.y * 1000000) / 1000000,
          lng: Math.round(p.x * 1000000) / 1000000,
          elevation: p.elevation ? Math.round(p.elevation * 10) / 10 : undefined,
          time: p.time,
        }));
      }

      // Create GeoJSON LineString
      const lineString: GeoJSON.LineString = {
        type: "LineString",
        coordinates: simplifiedPoints.map((p) => {
          const coord = [p.lng, p.lat];
          if (p.elevation !== undefined) {
            coord.push(p.elevation);
          }
          return coord;
        }),
      };

      lodLevels.push({
        zoomLevel,
        simplificationTolerance: tolerance,
        points: simplifiedPoints,
        lineString,
      });
    }

    progressCallback?.(1);
    return lodLevels;
  }

  private static extractTrackName(gpxDoc: Document): string | undefined {
    const name = gpxDoc.querySelector("trk > name");
    return name?.textContent || undefined;
  }

  private static extractTrackDescription(gpxDoc: Document): string | undefined {
    const desc = gpxDoc.querySelector("trk > desc");
    return desc?.textContent || undefined;
  }

  private static generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
  }

  // Utility method for getting appropriate LOD level based on zoom
  static getLODLevel(zoomLevel: number): number {
    for (let i = this.LOD_LEVELS.length - 1; i >= 0; i--) {
      if (zoomLevel >= this.LOD_LEVELS[i].zoomLevel) {
        return i;
      }
    }
    return 0;
  }

  // Generate heatmap data from track points
  static generateHeatmapData(trackPoints: TrackPoint[]): Array<[number, number, number]> {
    const heatmapData: Array<[number, number, number]> = [];
    const pointDensity: Map<string, number> = new Map();

    // Count point density in grid cells
    const gridSize = 0.001; // Roughly 100m at equator

    for (const point of trackPoints) {
      const gridX = Math.floor(point.lat / gridSize);
      const gridY = Math.floor(point.lng / gridSize);
      const key = `${gridX},${gridY}`;

      pointDensity.set(key, (pointDensity.get(key) || 0) + 1);
    }

    // Convert to heatmap format
    for (const [key, density] of pointDensity.entries()) {
      const [gridX, gridY] = key.split(",").map(Number);
      const lat = gridX * gridSize + gridSize / 2;
      const lng = gridY * gridSize + gridSize / 2;

      // Normalize intensity between 0 and 1
      const intensity = Math.min(density / 10, 1);
      if (intensity > 0.1) {
        // Only add points with reasonable intensity
        heatmapData.push([lat, lng, intensity]);
      }
    }

    return heatmapData;
  }

  // Utility method for spatial queries
  static queryPointsInBounds(
    spatialIndex: KDBush,
    trackPoints: TrackPoint[],
    bounds: { north: number; south: number; east: number; west: number },
    maxPoints?: number,
  ): TrackPoint[] {
    const ids = spatialIndex.range(bounds.west, bounds.south, bounds.east, bounds.north);

    if (maxPoints && ids.length > maxPoints) {
      // Sample points if too many
      const step = Math.ceil(ids.length / maxPoints);
      return ids.filter((_: any, i: number) => i % step === 0).map((id: number) => trackPoints[id]);
    }

    return ids.map((id: number) => trackPoints[id]);
  }
}
