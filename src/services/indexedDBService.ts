import type { Project, AppSettings, ProjectExport } from "../types";
import KDBush from "kdbush";
import { GPXProcessor } from "./gpxProcessor";

export class IndexedDBService {
  private static readonly DB_NAME = "TrackDBInsights";
  private static readonly DB_VERSION = 1;
  private static readonly PROJECTS_STORE = "projects";
  private static readonly SETTINGS_STORE = "settings";
  private static readonly SETTINGS_KEY = "app-settings";

  private static db: IDBDatabase | null = null;

  /**
   * Initialize IndexedDB connection
   */
  static async init(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);

      request.onerror = () => reject(new Error("Failed to open IndexedDB"));

      request.onsuccess = () => {
        this.db = request.result;
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        // Create projects store
        if (!db.objectStoreNames.contains(this.PROJECTS_STORE)) {
          const projectStore = db.createObjectStore(this.PROJECTS_STORE, { keyPath: "id" });
          projectStore.createIndex("createdDate", "createdDate", { unique: false });
          projectStore.createIndex("lastModified", "lastModified", { unique: false });
        }

        // Create settings store
        if (!db.objectStoreNames.contains(this.SETTINGS_STORE)) {
          db.createObjectStore(this.SETTINGS_STORE, { keyPath: "key" });
        }
      };
    });
  }

  /**
   * Ensure database is initialized
   */
  private static async ensureDB(): Promise<IDBDatabase> {
    if (!this.db) {
      await this.init();
    }
    if (!this.db) {
      throw new Error("Failed to initialize IndexedDB");
    }
    return this.db;
  }

  /**
   * Get all projects
   */
  static async getProjects(): Promise<Project[]> {
    const db = await this.ensureDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.PROJECTS_STORE], "readonly");
      const store = transaction.objectStore(this.PROJECTS_STORE);
      const request = store.getAll();

      request.onsuccess = () => {
        const projects = request.result || [];
        // Deserialize projects (rebuild spatial indices, convert dates, etc.)
        const deserializedProjects = projects.map((project) => this.deserializeProject(project));
        resolve(deserializedProjects);
      };

      request.onerror = () => reject(new Error("Failed to get projects"));
    });
  }

  /**
   * Save a project
   */
  static async saveProject(project: Project): Promise<void> {
    const db = await this.ensureDB();

    // Serialize project for storage
    const serializedProject = this.serializeProject(project);

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.PROJECTS_STORE], "readwrite");
      const store = transaction.objectStore(this.PROJECTS_STORE);
      const request = store.put(serializedProject);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error("Failed to save project"));
    });
  }

  /**
   * Delete a project
   */
  static async deleteProject(projectId: string): Promise<void> {
    const db = await this.ensureDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.PROJECTS_STORE], "readwrite");
      const store = transaction.objectStore(this.PROJECTS_STORE);
      const request = store.delete(projectId);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error("Failed to delete project"));
    });
  }

  /**
   * Get a single project by ID
   */
  static async getProject(projectId: string): Promise<Project | null> {
    const db = await this.ensureDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.PROJECTS_STORE], "readonly");
      const store = transaction.objectStore(this.PROJECTS_STORE);
      const request = store.get(projectId);

      request.onsuccess = () => {
        const project = request.result;
        if (project) {
          resolve(this.deserializeProject(project));
        } else {
          resolve(null);
        }
      };

      request.onerror = () => reject(new Error("Failed to get project"));
    });
  }

  /**
   * Get app settings
   */
  static async getSettings(): Promise<AppSettings> {
    const db = await this.ensureDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.SETTINGS_STORE], "readonly");
      const store = transaction.objectStore(this.SETTINGS_STORE);
      const request = store.get(this.SETTINGS_KEY);

      request.onsuccess = () => {
        const settings = request.result?.value;
        if (settings) {
          resolve(settings);
        } else {
          // Return default settings
          resolve({
            defaultMapStyle: "openstreetmap",
            theme: "light",
            language: "en",
            units: "metric",
            autoSave: true,
            maxTrackPoints: 10000,
            heatmapEnabled: true,
            heatmapPerformanceMode: false,
            heatmapWidth: 50,
          });
        }
      };

      request.onerror = () => reject(new Error("Failed to get settings"));
    });
  }

  /**
   * Save app settings
   */
  static async saveSettings(settings: AppSettings): Promise<void> {
    const db = await this.ensureDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.SETTINGS_STORE], "readwrite");
      const store = transaction.objectStore(this.SETTINGS_STORE);
      const request = store.put({ key: this.SETTINGS_KEY, value: settings });

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error("Failed to save settings"));
    });
  }

  /**
   * Export project data
   */
  static async exportProject(projectId: string): Promise<ProjectExport> {
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error("Project not found");
    }

    return {
      version: "1.0.0",
      exportDate: new Date().toISOString(),
      project: this.serializeProject(project),
    };
  }

  /**
   * Import project data
   */
  static async importProject(jsonData: string): Promise<string> {
    const importData: ProjectExport = JSON.parse(jsonData);

    // Version compatibility check
    if (!importData.version || !this.isVersionCompatible(importData.version)) {
      throw new Error("Incompatible project version");
    }

    // Generate new ID to avoid conflicts
    const project = this.deserializeProject(importData.project);
    project.id = this.generateId();
    project.name = `${project.name} (Imported)`;
    project.lastModified = new Date();

    await this.saveProject(project);
    return project.id;
  }

  /**
   * Get storage usage information
   */
  static async getStorageInfo(): Promise<{ used: number; available: number; percentage: number }> {
    try {
      if ("storage" in navigator && "estimate" in navigator.storage) {
        const estimate = await navigator.storage.estimate();
        const used = estimate.usage || 0;
        const quota = estimate.quota || 0;

        return {
          used: Math.round(used / (1024 * 1024)), // Convert to MB
          available: Math.round((quota - used) / (1024 * 1024)), // Convert to MB
          percentage: quota > 0 ? Math.round((used / quota) * 100) : 0,
        };
      } else {
        // Fallback for browsers without storage estimation
        return {
          used: 0,
          available: 1000, // Assume 1GB available
          percentage: 0,
        };
      }
    } catch (error) {
      console.warn("Could not estimate storage usage:", error);
      return {
        used: 0,
        available: 1000,
        percentage: 0,
      };
    }
  }

  /**
   * Clear all data
   */
  static async clearAllData(): Promise<void> {
    const db = await this.ensureDB();

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([this.PROJECTS_STORE, this.SETTINGS_STORE], "readwrite");

      const projectStore = transaction.objectStore(this.PROJECTS_STORE);
      const settingsStore = transaction.objectStore(this.SETTINGS_STORE);

      const clearProjects = projectStore.clear();
      const clearSettings = settingsStore.clear();

      let completed = 0;
      const total = 2;

      const checkComplete = () => {
        completed++;
        if (completed === total) {
          resolve();
        }
      };

      clearProjects.onsuccess = checkComplete;
      clearSettings.onsuccess = checkComplete;

      clearProjects.onerror = () => reject(new Error("Failed to clear projects"));
      clearSettings.onerror = () => reject(new Error("Failed to clear settings"));
    });
  }

  /**
   * Serialize project for storage (same logic as StorageService)
   */
  private static serializeProject(project: Project): any {
    return {
      ...project,
      // Exclude non-serializable data
      combinedSpatialIndex: undefined,
      heatmapManager: undefined,
      // Optimize heatmap data for storage
      heatmapData:
        project.heatmapData?.length > 1000
          ? project.heatmapData.filter((_, i) => i % 2 === 0) // Reduce density if too large
          : project.heatmapData,
      // Serialize tracks with only essential LOD level
      tracks: project.tracks.map((track) => ({
        ...track,
        spatialIndex: undefined, // Will be rebuilt on load
        lodLevels: track.lodLevels.length > 0 ? [track.lodLevels[0]] : [], // Keep only base LOD
      })),
    };
  }

  /**
   * Deserialize project from storage (same logic as StorageService)
   */
  private static deserializeProject(projectData: any): Project {
    // Rebuild spatial indices for tracks
    const tracks = projectData.tracks.map((trackData: any) => {
      // Reconstruct track points with proper dates
      const trackPoints = trackData.trackPoints.map((point: any) => ({
        ...point,
        time: point.time ? new Date(point.time) : undefined,
      }));

      const track = {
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
        track.lodLevels = track.lodLevels.map((level: any) => ({
          ...level,
          points: level.points.map((point: any) => ({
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
      // Ensure new heatmap settings exist with defaults for backward compatibility
      settings: {
        ...projectData.settings,
        heatmapGridSize: projectData.settings?.heatmapGridSize ?? 0.0005,
        heatmapSampleInterval: projectData.settings?.heatmapSampleInterval ?? 25,
        heatmapSmoothingRadius: projectData.settings?.heatmapSmoothingRadius ?? 0.001,
        heatmapViewportBuffer: projectData.settings?.heatmapViewportBuffer ?? 0.3,
        heatmapAutoUpdate: projectData.settings?.heatmapAutoUpdate ?? true,
      },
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

  /**
   * Regenerate LOD levels for a track
   */
  private static regenerateLODLevels(trackPoints: any[]): any[] {
    // Simple fallback LOD generation if GPXProcessor method is not accessible
    return [
      {
        zoom: 0,
        points: trackPoints,
        lineString: {
          type: "LineString",
          coordinates: trackPoints.map((p) => [p.lng, p.lat, p.elevation]),
        },
      },
    ];
  }

  /**
   * Regenerate GeoJSON for a track
   */
  private static regenerateGeoJSON(trackPoints: any[]): any {
    return {
      type: "LineString",
      coordinates: trackPoints.map((p) => [p.lng, p.lat, p.elevation]),
    };
  }

  /**
   * Check if import version is compatible
   */
  private static isVersionCompatible(version: string): boolean {
    const major = parseInt(version.split(".")[0]);
    return major === 1; // Support version 1.x.x
  }

  /**
   * Generate unique ID
   */
  private static generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
  }

  /**
   * Add tracks to project (same logic as StorageService)
   */
  static async addTracksToProject(projectId: string, tracks: any[]): Promise<void> {
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error("Project not found");
    }

    // Add tracks to project
    project.tracks.push(...tracks);
    project.lastModified = new Date();

    // Recalculate project statistics
    this.updateProjectStats(project);

    // Rebuild combined spatial index
    this.rebuildCombinedSpatialIndex(project);

    // Regenerate heatmap data
    await this.regenerateHeatmapData(project);

    await this.saveProject(project);
  }

  /**
   * Update project statistics
   */
  private static updateProjectStats(project: Project): void {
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

      if (track.totalTime && track.totalTime > 0) {
        stats.totalTime += track.totalTime;
        hasTime = true;
      }

      // Update bounds
      for (const point of track.trackPoints) {
        stats.bounds.north = Math.max(stats.bounds.north, point.lat);
        stats.bounds.south = Math.min(stats.bounds.south, point.lat);
        stats.bounds.east = Math.max(stats.bounds.east, point.lng);
        stats.bounds.west = Math.min(stats.bounds.west, point.lng);
      }
    }

    // If no tracks have time data, set total time to 0
    if (!hasTime) {
      stats.totalTime = 0;
    }

    // Handle case where no tracks exist
    if (project.tracks.length === 0) {
      stats.bounds = { north: 0, south: 0, east: 0, west: 0 };
    }

    project.stats = stats;
  }

  /**
   * Rebuild combined spatial index
   */
  private static rebuildCombinedSpatialIndex(project: Project): void {
    const allPoints = project.tracks.flatMap((track) => track.trackPoints);
    if (allPoints.length === 0) {
      project.combinedSpatialIndex = undefined;
      return;
    }

    const index = new KDBush(allPoints.length);
    for (let i = 0; i < allPoints.length; i++) {
      const p = allPoints[i];
      index.add(p.lng, p.lat);
    }
    index.finish();
    project.combinedSpatialIndex = index;
  }

  /**
   * Regenerate heatmap data
   */
  private static async regenerateHeatmapData(project: Project): Promise<void> {
    if (project.tracks.length === 0) {
      project.heatmapData = [];
      (project as any).heatmapManager = null;
      return;
    }

    try {
      // Use HeatmapManager for improved heatmap generation
      const { HeatmapManager } = await import("./heatmapManager");
      const heatmapManager = new HeatmapManager({
        baseGridSize: 0.0005,
        sampleInterval: 25,
        smoothingRadius: 0.001,
        viewportBuffer: 0.3,
      });

      heatmapManager.updateTracks(project.tracks);
      const heatmapPoints = heatmapManager.getHeatmapForView(12);
      project.heatmapData = heatmapPoints.map((point: any) => [point.lat, point.lng, point.intensity]);

      // Store heatmap manager for dynamic updates
      (project as any).heatmapManager = heatmapManager;
    } catch (error) {
      console.warn("Failed to use HeatmapManager, falling back to legacy method:", error);
      // Fallback to legacy method
      const allTrackPoints = project.tracks.flatMap((track) => track.trackPoints);
      project.heatmapData = GPXProcessor.generateHeatmapData(allTrackPoints);
    }
  }
}
