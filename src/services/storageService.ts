import type { Project, ProjectExport, GPXTrack, AppSettings } from "../types";
import KDBush from "kdbush";
import { GPXProcessor } from "./gpxProcessor";

export class StorageService {
  private static readonly PROJECTS_KEY = "track-db-insights-projects";
  private static readonly SETTINGS_KEY = "track-db-insights-settings";
  private static readonly VERSION = "1.0.0";

  // Default settings
  private static readonly DEFAULT_SETTINGS: AppSettings = {
    defaultMapStyle: "openstreetmap",
    theme: "light",
    language: "en",
    units: "metric",
    autoSave: true,
    maxTrackPoints: 10000,
    heatmapEnabled: true,
    heatmapPerformanceMode: false,
    heatmapWidth: 50,
  };

  /**
   * Get all projects from localStorage
   */
  static getProjects(): Project[] {
    try {
      const projectsJson = localStorage.getItem(this.PROJECTS_KEY);
      if (!projectsJson) {
        return [];
      }

      const projects = JSON.parse(projectsJson);

      // Deserialize projects (rebuild spatial indices, convert dates, etc.)
      return projects.map((project: any) => this.deserializeProject(project));
    } catch (error) {
      console.error("Error loading projects:", error);
      return [];
    }
  }

  /**
   * Save a project to localStorage
   */
  static saveProject(project: Project): void {
    try {
      const projects = this.getProjects();
      const existingIndex = projects.findIndex((p) => p.id === project.id);

      if (existingIndex >= 0) {
        projects[existingIndex] = project;
      } else {
        projects.push(project);
      }

      // Serialize projects (convert spatial indices to serializable format)
      const serializedProjects = projects.map((p) => this.serializeProject(p));

      try {
        localStorage.setItem(this.PROJECTS_KEY, JSON.stringify(serializedProjects));
      } catch (storageError: any) {
        if (storageError.name === "QuotaExceededError" || storageError.code === 22) {
          // Try to free up space by removing oldest projects
          const sortedProjects = projects.sort((a, b) => a.lastModified.getTime() - b.lastModified.getTime());

          // Remove projects until we can save or run out of projects to remove
          let projectsToKeep = sortedProjects.slice();
          while (projectsToKeep.length > 1) {
            projectsToKeep = projectsToKeep.slice(1);
            const reducedData = projectsToKeep.map((p) => this.serializeProject(p));

            try {
              localStorage.setItem(this.PROJECTS_KEY, JSON.stringify(reducedData));
              console.warn(`Storage quota exceeded. Removed ${sortedProjects.length - projectsToKeep.length} oldest projects.`);
              break;
            } catch {
              // Continue trying with fewer projects
            }
          }

          if (projectsToKeep.length <= 1) {
            throw new Error("Storage quota exceeded. Please clear some data or reduce file sizes.");
          }
        } else {
          throw storageError;
        }
      }
    } catch (error) {
      console.error("Error saving project:", error);
      throw new Error("Failed to save project to localStorage");
    }
  }

  /**
   * Delete a project from localStorage
   */
  static deleteProject(projectId: string): void {
    try {
      const projects = this.getProjects();
      const filteredProjects = projects.filter((p) => p.id !== projectId);

      const serializedProjects = filteredProjects.map((p) => this.serializeProject(p));
      localStorage.setItem(this.PROJECTS_KEY, JSON.stringify(serializedProjects));
    } catch (error) {
      console.error("Error deleting project:", error);
      throw new Error("Failed to delete project");
    }
  }

  /**
   * Get a specific project by ID
   */
  static getProject(projectId: string): Project | undefined {
    const projects = this.getProjects();
    return projects.find((p) => p.id === projectId);
  }

  /**
   * Export a project to a JSON file
   */
  static exportProject(project: Project): string {
    const exportData: ProjectExport = {
      version: this.VERSION,
      exportDate: new Date().toISOString(),
      project: this.serializeProject(project),
    };

    return JSON.stringify(exportData, null, 2);
  }

  /**
   * Import a project from JSON data
   */
  static importProject(jsonData: string): Project {
    try {
      const importData: ProjectExport = JSON.parse(jsonData);

      // Version compatibility check
      if (!importData.version || !this.isVersionCompatible(importData.version)) {
        throw new Error("Incompatible project version");
      }

      // Generate new ID to avoid conflicts
      const project = this.deserializeProject(importData.project);
      project.id = this.generateId();
      project.lastModified = new Date();

      return project;
    } catch (error) {
      console.error("Error importing project:", error);
      throw new Error("Invalid project file format");
    }
  }

  /**
   * Add tracks to an existing project
   */
  static addTracksToProject(projectId: string, tracks: GPXTrack[]): void {
    const project = this.getProject(projectId);
    if (!project) {
      throw new Error("Project not found");
    }

    // Add tracks
    project.tracks.push(...tracks);
    project.lastModified = new Date();

    // Recalculate project statistics
    this.updateProjectStats(project);

    // Rebuild combined spatial index
    this.rebuildCombinedSpatialIndex(project);

    // Regenerate heatmap data
    this.regenerateHeatmapData(project);

    this.saveProject(project);
  }

  /**
   * Get application settings
   */
  static getSettings(): AppSettings {
    try {
      const settingsJson = localStorage.getItem(this.SETTINGS_KEY);
      if (!settingsJson) {
        return { ...this.DEFAULT_SETTINGS };
      }

      const settings = JSON.parse(settingsJson);
      return { ...this.DEFAULT_SETTINGS, ...settings };
    } catch (error) {
      console.error("Error loading settings:", error);
      return { ...this.DEFAULT_SETTINGS };
    }
  }

  /**
   * Save application settings
   */
  static saveSettings(settings: AppSettings): void {
    try {
      localStorage.setItem(this.SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      console.error("Error saving settings:", error);
      throw new Error("Failed to save settings");
    }
  }

  /**
   * Get storage usage information
   */
  static getStorageInfo(): { used: number; available: number; percentage: number } {
    try {
      let used = 0;

      // Calculate used storage
      for (let key in localStorage) {
        if (localStorage.hasOwnProperty(key)) {
          used += localStorage[key].length;
        }
      }

      // Convert to MB
      used = used / (1024 * 1024);

      // Estimate available storage (most browsers have ~5-10MB limit)
      const estimated = 10; // MB
      const percentage = (used / estimated) * 100;

      return {
        used: Math.round(used * 100) / 100,
        available: Math.round((estimated - used) * 100) / 100,
        percentage: Math.round(percentage),
      };
    } catch (error) {
      console.error("Error calculating storage info:", error);
      return { used: 0, available: 0, percentage: 0 };
    }
  }

  /**
   * Clear all application data
   */
  static clearAll(): void {
    try {
      localStorage.removeItem(this.PROJECTS_KEY);
      localStorage.removeItem(this.SETTINGS_KEY);
    } catch (error) {
      console.error("Error clearing data:", error);
      throw new Error("Failed to clear data");
    }
  }

  // Private helper methods

  private static serializeProject(project: Project): any {
    return {
      ...project,
      tracks: project.tracks.map((track) => ({
        ...track,
        // Store only essential data for spatial index reconstruction
        spatialIndexData: {
          pointCount: track.trackPoints.length,
          nodeSize: 64,
        },
        // Remove heavy data that can be reconstructed
        spatialIndex: undefined,
        // Optimize track points by removing redundant data
        trackPoints: track.trackPoints.map((p) => ({
          lat: Math.round(p.lat * 1000000) / 1000000, // Reduce precision to save space
          lng: Math.round(p.lng * 1000000) / 1000000,
          elevation: p.elevation ? Math.round(p.elevation * 10) / 10 : undefined,
          time: p.time?.getTime(), // Store as timestamp
          // Remove optional fields if undefined
          ...(p.heartRate && { heartRate: p.heartRate }),
          ...(p.cadence && { cadence: p.cadence }),
          ...(p.power && { power: p.power }),
          ...(p.speed && { speed: Math.round(p.speed * 100) / 100 }),
        })),
        // Store only the highest detail LOD level, others can be regenerated
        lodLevels: [track.lodLevels[track.lodLevels.length - 1]],
        // Remove heavy GeoJSON data - can be reconstructed from points
        geoJson: undefined,
      })),
      // Don't store combined spatial index - rebuild on load
      combinedSpatialIndexData: undefined,
      combinedSpatialIndex: undefined,
      // Optimize heatmap data
      heatmapData: project.heatmapData.filter((_, i) => i % 2 === 0), // Reduce density by half
    };
  }

  private static deserializeProject(projectData: any): Project {
    // Rebuild spatial indices for tracks
    const tracks = projectData.tracks.map((trackData: any) => {
      // Reconstruct track points with proper dates
      const trackPoints = trackData.trackPoints.map((point: any) => ({
        ...point,
        time: point.time ? new Date(point.time) : undefined,
      }));

      const track: GPXTrack = {
        ...trackData,
        uploadDate: new Date(trackData.uploadDate),
        trackPoints,
        spatialIndex: (() => {
          const index = new KDBush(trackPoints.length);
          for (let i = 0; i < trackPoints.length; i++) {
            const p = trackPoints[i];
            index.add(p.lng, p.lat);
          }
          index.finish();
          return index;
        })(),
      };

      // Regenerate all LOD levels if only one was stored
      if (track.lodLevels.length === 1) {
        track.lodLevels = this.regenerateLODLevels(trackPoints);
      } else {
        // Convert date strings in existing LOD levels
        track.lodLevels = track.lodLevels.map((level) => ({
          ...level,
          points: level.points.map((point) => ({
            ...point,
            time: point.time ? new Date(point.time) : undefined,
          })),
        }));
      }

      // Regenerate GeoJSON from track points if missing
      if (!track.geoJson) {
        track.geoJson = this.regenerateGeoJSON(trackPoints);
      }

      return track;
    });

    const project: Project = {
      ...projectData,
      createdDate: new Date(projectData.createdDate),
      lastModified: new Date(projectData.lastModified),
      tracks,
    };

    // Rebuild combined spatial index if it existed
    if (projectData.combinedSpatialIndexData) {
      const combinedIndex = new KDBush(projectData.combinedSpatialIndexData.points.length);
      for (let i = 0; i < projectData.combinedSpatialIndexData.points.length; i++) {
        const p = projectData.combinedSpatialIndexData.points[i];
        combinedIndex.add(p.lng, p.lat);
      }
      combinedIndex.finish();
      project.combinedSpatialIndex = combinedIndex;
    }

    return project;
  }

  static updateProjectStats(project: Project): void {
    const stats = {
      totalTracks: project.tracks.length,
      totalDistance: 0,
      totalElevationGain: 0,
      totalTime: 0,
      totalPoints: 0,
      bounds: {
        north: -Infinity,
        south: Infinity,
        east: -Infinity,
        west: Infinity,
      },
    };

    let hasTime = false;

    for (const track of project.tracks) {
      stats.totalDistance += track.totalDistance;
      stats.totalElevationGain += track.totalElevationGain;
      stats.totalPoints += track.trackPoints.length;

      if (track.totalTime) {
        stats.totalTime += track.totalTime;
        hasTime = true;
      }

      // Update bounds
      stats.bounds.north = Math.max(stats.bounds.north, track.bounds.north);
      stats.bounds.south = Math.min(stats.bounds.south, track.bounds.south);
      stats.bounds.east = Math.max(stats.bounds.east, track.bounds.east);
      stats.bounds.west = Math.min(stats.bounds.west, track.bounds.west);
    }

    // Reset bounds if no tracks
    if (project.tracks.length === 0) {
      stats.bounds = { north: 0, south: 0, east: 0, west: 0 };
    }

    project.stats = {
      ...stats,
      totalTime: hasTime ? stats.totalTime : undefined,
    };
  }

  private static rebuildCombinedSpatialIndex(project: Project): void {
    const allPoints: Array<any> = [];

    for (const track of project.tracks) {
      for (const point of track.trackPoints) {
        allPoints.push({
          ...point,
          trackId: track.id,
        });
      }
    }

    if (allPoints.length > 0) {
      const combinedIndex = new KDBush(allPoints.length);
      for (let i = 0; i < allPoints.length; i++) {
        const p = allPoints[i];
        combinedIndex.add(p.lng, p.lat);
      }
      combinedIndex.finish();
      project.combinedSpatialIndex = combinedIndex;
    }
  }

  private static regenerateHeatmapData(project: Project): void {
    if (project.tracks.length === 0) {
      project.heatmapData = [];
      return;
    }

    // Combine all track points
    const allTrackPoints = project.tracks.flatMap((track) => track.trackPoints);

    // Use the GPXProcessor method to generate heatmap data
    project.heatmapData = GPXProcessor.generateHeatmapData(allTrackPoints);

    console.log(`Generated heatmap with ${project.heatmapData.length} points for project "${project.name}"`);
  }

  private static isVersionCompatible(version: string): boolean {
    // Simple version compatibility check
    const [major] = version.split(".").map(Number);
    const [currentMajor] = this.VERSION.split(".").map(Number);

    return major === currentMajor;
  }

  private static generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
  }

  private static regenerateLODLevels(trackPoints: any[]): any[] {
    const LOD_LEVELS = [
      { zoomLevel: 0, tolerance: 0.01 },
      { zoomLevel: 5, tolerance: 0.005 },
      { zoomLevel: 8, tolerance: 0.002 },
      { zoomLevel: 12, tolerance: 0.0005 },
      { zoomLevel: 16, tolerance: 0.0001 },
      { zoomLevel: 20, tolerance: 0 },
    ];

    return LOD_LEVELS.map(({ zoomLevel, tolerance }) => {
      let points = trackPoints;

      if (tolerance > 0) {
        // Simple decimation for storage efficiency
        const step = Math.max(1, Math.floor(tolerance * 10000));
        points = trackPoints.filter((_, i) => i % step === 0);
      }

      return {
        zoomLevel,
        simplificationTolerance: tolerance,
        points,
        lineString: {
          type: "LineString",
          coordinates: points.map((p: any) => [p.lng, p.lat, p.elevation].filter((x) => x !== undefined)),
        },
      };
    });
  }

  private static regenerateGeoJSON(trackPoints: any[]): any {
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: trackPoints.map((p: any) => [p.lng, p.lat, p.elevation].filter((x) => x !== undefined)),
          },
          properties: {},
        },
      ],
    };
  }
}
