import type KDBush from "kdbush";

// Core GPX track point with enhanced metadata
export interface TrackPoint {
  lat: number;
  lng: number;
  elevation?: number;
  time?: Date;
  heartRate?: number;
  cadence?: number;
  power?: number;
  temperature?: number;
  speed?: number;
}

// Simplified track point for LOD system
export interface SimplifiedPoint {
  lat: number;
  lng: number;
  elevation?: number;
  time?: Date;
}

// LOD levels with pre-computed simplified tracks
export interface LODLevel {
  zoomLevel: number;
  simplificationTolerance: number;
  points: SimplifiedPoint[];
  lineString: any;
}

// Individual GPX file data after processing
export interface GPXTrack {
  id: string;
  name: string;
  description?: string;
  originalFileName: string;
  uploadDate: Date;
  totalDistance: number;
  totalElevationGain: number;
  totalTime?: number;
  averageSpeed?: number;
  maxSpeed?: number;
  minElevation?: number;
  maxElevation?: number;

  // Raw data
  trackPoints: TrackPoint[];

  // Pre-computed LOD levels
  lodLevels: LODLevel[];

  // GeoJSON representation
  geoJson: any;

  // Spatial index for fast queries
  spatialIndex: KDBush;

  // Bounding box for quick spatial queries
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
}

// Project containing multiple GPX tracks
export interface Project {
  id: string;
  name: string;
  description?: string;
  createdDate: Date;
  lastModified: Date;

  // All tracks in this project
  tracks: GPXTrack[];

  // Combined spatial index for all tracks
  combinedSpatialIndex?: KDBush;

  // Project-level statistics
  stats: {
    totalTracks: number;
    totalDistance: number;
    totalElevationGain: number;
    totalTime?: number;
    totalPoints: number;
    bounds: {
      north: number;
      south: number;
      east: number;
      west: number;
    };
  };

  // Heatmap data (pre-computed for performance)
  heatmapData: Array<[number, number, number]>; // [lat, lng, intensity]

  // Settings for this project
  settings: {
    defaultMapStyle: string;
    heatmapIntensity: number;
    heatmapRadius: number;
    trackOpacity: number;
    trackWidth: number;
    showElevationProfile: boolean;
    colorScheme: "elevation" | "speed" | "time" | "uniform";
  };
}

// Export/Import format for projects
export interface ProjectExport {
  version: string;
  exportDate: string;
  project: Project;
}

// Progress callback for long-running operations
export interface ProgressCallback {
  (progress: number, message: string): void;
}

// File upload result
export interface FileUploadResult {
  success: boolean;
  fileName: string;
  error?: string;
  trackId?: string;
}

// Spatial query parameters
export interface SpatialQuery {
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
  maxPoints?: number;
  lodLevel?: number;
}

// Map view state
export interface MapViewState {
  center: [number, number];
  zoom: number;
  bounds: {
    north: number;
    south: number;
    east: number;
    west: number;
  };
}

// Layer configuration
export interface LayerConfig {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  zIndex: number;
}

// Heatmap configuration
export interface HeatmapConfig extends LayerConfig {
  radius: number;
  intensity: number;
  gradient: Record<string, string>;
}

// Track layer configuration
export interface TrackLayerConfig extends LayerConfig {
  color: string;
  width: number;
  colorBy: "elevation" | "speed" | "time" | "uniform";
  showDirection: boolean;
}

// Application state
export interface AppState {
  currentProject?: Project;
  projects: Project[];
  isLoading: boolean;
  loadingMessage: string;
  loadingProgress: number;
  mapViewState: MapViewState;
  selectedTracks: string[];
  sidebarOpen: boolean;
  activeTab: "projects" | "tracks" | "analysis" | "settings";
}

// Settings
export interface AppSettings {
  defaultMapStyle: string;
  theme: "light" | "dark" | "auto";
  language: string;
  units: "metric" | "imperial";
  autoSave: boolean;
  maxTrackPoints: number;
  heatmapEnabled: boolean;
  heatmapPerformanceMode: boolean;
  heatmapWidth: number; // Width of heatmap lines in meters
}

// Error types
export interface AppError {
  type: "file-parse" | "storage" | "memory" | "network" | "general";
  message: string;
  details?: string;
  timestamp: Date;
}
