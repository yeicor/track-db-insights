import { createSignal, createEffect } from "solid-js";
import type { Project, GPXTrack, AppSettings, MapViewState, AppError, ProgressCallback, ProjectExport } from "../types";
import { IndexedDBService } from "../services/indexedDBService";

// Create reactive signals for application state
const [projects, setProjects] = createSignal<Project[]>([]);
const [currentProject, setCurrentProject] = createSignal<Project | undefined>();
const [isLoading, setIsLoading] = createSignal(false);
const [loadingMessage, setLoadingMessage] = createSignal("");
const [loadingProgress, setLoadingProgress] = createSignal(0);
const [selectedTracks, setSelectedTracks] = createSignal<string[]>([]);
const [sidebarOpen, setSidebarOpen] = createSignal(true);
const [activeTab, setActiveTab] = createSignal<"projects" | "tracks" | "analysis" | "settings">("projects");
const [appSettings, setAppSettings] = createSignal<AppSettings>({
  defaultMapStyle: "openstreetmap",
  theme: "light",
  language: "en",
  units: "metric",
  autoSave: true,
  maxTrackPoints: 10000,
  heatmapEnabled: true,
  heatmapPerformanceMode: false,
  heatmapWidth: 50, // 50 meters width for heatmap lines
});
const [errors, setErrors] = createSignal<AppError[]>([]);

// Map view state
const [mapViewState, setMapViewState] = createSignal<MapViewState>({
  center: [0, 0],
  zoom: 2,
  bounds: {
    north: 85,
    south: -85,
    east: 180,
    west: -180,
  },
});

// Initialize store with data from IndexedDB
const initializeStore = async () => {
  try {
    // Initialize IndexedDB
    await IndexedDBService.init();

    // Load settings
    const settings = await IndexedDBService.getSettings();
    setAppSettings(settings);

    // Load projects
    const savedProjects = await IndexedDBService.getProjects();
    setProjects(savedProjects);

    // Set the first project as current if available
    if (savedProjects.length > 0) {
      setCurrentProject(savedProjects[0]);
      updateMapBounds(savedProjects[0]);
    }
  } catch (error) {
    console.error("Failed to initialize store:", error);
    addError({
      type: "storage",
      message: "Failed to load saved projects",
      details: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date(),
    });
  }
};

// Auto-save effect
// Auto-save current project when it changes
createEffect(() => {
  const settings = appSettings();
  if (settings.autoSave && currentProject()) {
    IndexedDBService.saveProject(currentProject()!).catch((error) => {
      console.error("Auto-save failed:", error);
    });
  }
});

// Helper functions
const updateMapBounds = (project: Project) => {
  if (project.tracks.length > 0) {
    const bounds = project.stats.bounds;
    const centerLat = (bounds.north + bounds.south) / 2;
    const centerLng = (bounds.east + bounds.west) / 2;

    setMapViewState({
      center: [centerLng, centerLat],
      zoom: calculateZoomLevel(bounds),
      bounds,
    });
  }
};

const calculateZoomLevel = (bounds: { north: number; south: number; east: number; west: number }): number => {
  const latDiff = bounds.north - bounds.south;
  const lngDiff = bounds.east - bounds.west;
  const maxDiff = Math.max(latDiff, lngDiff);

  // Simple zoom calculation based on bounds size
  if (maxDiff > 10) return 4;
  if (maxDiff > 5) return 6;
  if (maxDiff > 2) return 8;
  if (maxDiff > 1) return 10;
  if (maxDiff > 0.5) return 12;
  if (maxDiff > 0.1) return 14;
  return 16;
};

const addError = (error: AppError) => {
  setErrors((prev) => [...prev, error]);

  // Auto-remove errors after 10 seconds
  setTimeout(() => {
    setErrors((prev) => prev.filter((e) => e !== error));
  }, 10000);
};

// Public API
export const appStore = {
  // State getters
  projects,
  currentProject,
  isLoading,
  loadingMessage,
  loadingProgress,
  selectedTracks,
  sidebarOpen,
  activeTab,
  mapViewState,
  appSettings,
  errors,

  // Actions
  initialize: initializeStore,

  // Project management
  createProject: async (name: string, description?: string): Promise<Project> => {
    const project: Project = {
      id: Date.now().toString(36) + Math.random().toString(36).substr(2),
      name,
      description,
      createdDate: new Date(),
      lastModified: new Date(),
      tracks: [],
      stats: {
        totalTracks: 0,
        totalDistance: 0,
        totalElevationGain: 0,
        totalPoints: 0,
        bounds: { north: 0, south: 0, east: 0, west: 0 },
      },
      heatmapData: [],
      settings: {
        defaultMapStyle: appSettings().defaultMapStyle,
        heatmapIntensity: 0.8,
        heatmapRadius: 25,
        trackOpacity: 0.8,
        trackWidth: 3,
        showElevationProfile: true,
        colorScheme: "elevation",
      },
    };

    try {
      await IndexedDBService.saveProject(project);
      setProjects((prev) => [...prev, project]);
      setCurrentProject(project);
      console.log(`Created project: ${project.name}`);
      return project;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      const isQuotaError = errorMessage.includes("quota") || errorMessage.includes("storage");

      addError({
        type: "storage",
        message: isQuotaError ? "Storage limit reached" : "Failed to create project",
        details: isQuotaError ? "Your browser's storage is full. Try clearing old data or reducing file sizes." : errorMessage,
        timestamp: new Date(),
      });
      throw error;
    }
  },

  selectProject: (projectId: string) => {
    const project = projects().find((p) => p.id === projectId);
    if (project) {
      setCurrentProject(project);
      updateMapBounds(project);
      setSelectedTracks([]);
    }
  },

  deleteProject: async (projectId: string) => {
    try {
      await IndexedDBService.deleteProject(projectId);
      setProjects((prev) => prev.filter((p) => p.id !== projectId));

      // If the deleted project is currently selected, clear selection
      if (currentProject()?.id === projectId) {
        setCurrentProject(undefined);
      }
    } catch (error) {
      addError({
        type: "storage",
        message: "Failed to delete project",
        details: error instanceof Error ? error.message : "Unknown error",
        timestamp: new Date(),
      });
      throw error;
    }
  },

  addTracksToProject: async (projectId: string, tracks: GPXTrack[]) => {
    try {
      await IndexedDBService.addTracksToProject(projectId, tracks);

      // Update local state
      const updatedProject = await IndexedDBService.getProject(projectId);
      if (updatedProject) {
        setProjects((prev) =>
          prev.map((p) => {
            if (p.id === projectId) {
              // Update current project if it's the same
              if (currentProject()?.id === projectId) {
                setCurrentProject(updatedProject);
                updateMapBounds(updatedProject);
              }

              return updatedProject;
            }
            return p;
          }),
        );
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      const isQuotaError = errorMessage.includes("quota") || errorMessage.includes("storage");

      addError({
        type: "storage",
        message: isQuotaError ? "Storage limit reached" : "Failed to add tracks to project",
        details: isQuotaError ? "Your browser's storage is full. Try exporting and deleting old projects, or reduce file sizes." : errorMessage,
        timestamp: new Date(),
      });
      throw error;
    }
  },

  exportProject: async (project: Project): Promise<ProjectExport> => {
    if (!project) {
      throw new Error("No project to export");
    }

    try {
      return await IndexedDBService.exportProject(project.id);
    } catch (error) {
      addError({
        type: "storage",
        message: "Failed to export project",
        details: error instanceof Error ? error.message : "Unknown error",
        timestamp: new Date(),
      });
      throw error;
    }
  },

  importProject: async (jsonData: string): Promise<Project> => {
    try {
      const projectId = await IndexedDBService.importProject(jsonData);
      const project = await IndexedDBService.getProject(projectId);

      if (project) {
        setProjects((prev) => [...prev, project]);
        setCurrentProject(project);
        updateMapBounds(project);
        return project;
      } else {
        throw new Error("Failed to load imported project");
      }
    } catch (error) {
      addError({
        type: "storage",
        message: "Failed to import project",
        details: error instanceof Error ? error.message : "Unknown error",
        timestamp: new Date(),
      });
      throw error;
    }
  },

  // Track selection
  selectTracks: (trackIds: string[]) => {
    setSelectedTracks(trackIds);
  },

  toggleTrackSelection: (trackId: string) => {
    setSelectedTracks((prev) => (prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId]));
  },

  // UI state management
  toggleSidebar: () => {
    setSidebarOpen((prev) => !prev);
  },

  setActiveTab: (tab: "projects" | "tracks" | "analysis" | "settings") => {
    setActiveTab(tab);
  },

  // Map state management
  updateMapViewState: (newState: Partial<MapViewState>) => {
    setMapViewState((prev) => ({ ...prev, ...newState }));
  },

  // Loading state management
  setLoading: (loading: boolean, message?: string, progress?: number) => {
    setIsLoading(loading);
    if (message !== undefined) setLoadingMessage(message);
    if (progress !== undefined) setLoadingProgress(progress);
  },

  createProgressCallback: (): ProgressCallback => {
    return (progress: number, message: string) => {
      setLoadingProgress(progress);
      setLoadingMessage(message);
    };
  },

  // Settings management
  updateSettings: async (newSettings: Partial<AppSettings>) => {
    const updatedSettings = { ...appSettings(), ...newSettings };
    setAppSettings(updatedSettings);

    try {
      await IndexedDBService.saveSettings(updatedSettings);
    } catch (error) {
      addError({
        type: "storage",
        message: "Failed to save settings",
        details: error instanceof Error ? error.message : "Unknown error",
        timestamp: new Date(),
      });
    }
  },

  // Error management
  addError: (error: Omit<AppError, "timestamp">) => {
    addError({ ...error, timestamp: new Date() });
  },

  removeError: (error: AppError) => {
    setErrors((prev) => prev.filter((e) => e !== error));
  },

  clearErrors: () => {
    setErrors([]);
  },

  // Delete individual track from project
  deleteTrack: async (projectId: string, trackId: string) => {
    const targetProject = projects().find((p) => p.id === projectId);
    if (!targetProject) return;

    try {
      // Remove track from project
      targetProject.tracks = targetProject.tracks.filter((track) => track.id !== trackId);

      // Update project stats
      const allPoints = targetProject.tracks.flatMap((track) => track.trackPoints);
      const stats = {
        totalTracks: targetProject.tracks.length,
        totalDistance: targetProject.tracks.reduce((sum, track) => sum + track.totalDistance, 0),
        totalElevationGain: targetProject.tracks.reduce((sum, track) => sum + track.totalElevationGain, 0),
        totalTime: targetProject.tracks.reduce((sum, track) => sum + (track.totalTime || 0), 0),
        totalPoints: allPoints.length,
        bounds:
          allPoints.length > 0
            ? {
                north: Math.max(...allPoints.map((p) => p.lat)),
                south: Math.min(...allPoints.map((p) => p.lat)),
                east: Math.max(...allPoints.map((p) => p.lng)),
                west: Math.min(...allPoints.map((p) => p.lng)),
              }
            : { north: 0, south: 0, east: 0, west: 0 },
      };
      targetProject.stats = stats;

      // Regenerate heatmap data with new HeatmapManager
      if (allPoints.length === 0) {
        targetProject.heatmapData = [];
        (targetProject as any).heatmapManager = null;
      } else {
        try {
          const { HeatmapManager } = await import("../services/heatmapManager");
          const heatmapManager = new HeatmapManager({
            baseGridSize: 0.0005,
            sampleInterval: 25,
            smoothingRadius: 0.001,
            viewportBuffer: 0.3,
          });

          heatmapManager.updateTracks(targetProject.tracks);
          const heatmapPoints = heatmapManager.getHeatmapForView(12);
          targetProject.heatmapData = heatmapPoints.map((point: any) => [point.lat, point.lng, point.intensity]);

          // Store heatmap manager for dynamic updatesI
          (targetProject as any).heatmapManager = heatmapManager;
        } catch (error) {
          console.warn("Failed to regenerate heatmap with HeatmapManager, using fallback:", error);
          // Fallback to legacy heatmap generation
          const { GPXProcessor } = await import("../services/gpxProcessor");
          targetProject.heatmapData = GPXProcessor.generateHeatmapData(allPoints);
        }
      }

      // Save updated project
      await IndexedDBService.saveProject(targetProject);

      // Update current project if it's the one we modified
      if (currentProject()?.id === targetProject.id) {
        setCurrentProject({ ...targetProject });
      }

      // Update projects list
      setProjects((prev) => prev.map((p) => (p.id === targetProject.id ? targetProject : p)));

      // Clear track selection if deleted track was selected
      const currentSelected = selectedTracks().filter((id) => id !== trackId);
      if (currentSelected.length !== selectedTracks().length) {
        setSelectedTracks(currentSelected);
      }

      console.log(`Track "${trackId}" deleted from project "${targetProject.name}"`);
    } catch (error) {
      console.error("Failed to delete track:", error);
    }
  },

  // Manual heatmap regeneration for existing projects
  regenerateHeatmap: async (projectId?: string) => {
    const targetProject = projectId ? projects().find((p) => p.id === projectId) : currentProject();
    if (!targetProject) {
      console.warn("No project selected for heatmap regeneration");
      return;
    }

    try {
      if (targetProject.tracks.length === 0) {
        targetProject.heatmapData = [];
        (targetProject as any).heatmapManager = null;
      } else {
        // Use HeatmapManager for improved heatmap generation
        const { HeatmapManager } = await import("../services/heatmapManager");
        const heatmapManager = new HeatmapManager({
          baseGridSize: 0.0005,
          sampleInterval: 25,
          smoothingRadius: 0.001,
          viewportBuffer: 0.3,
        });

        heatmapManager.updateTracks(targetProject.tracks);
        const heatmapPoints = heatmapManager.getHeatmapForView(12); // Default zoom level

        // Convert to legacy format for compatibility
        targetProject.heatmapData = heatmapPoints.map((point: any) => [point.lat, point.lng, point.intensity]);

        // Initialize heatmap manager on project for dynamic updates
        (targetProject as any).heatmapManager = heatmapManager;
      }

      // Save the updated project
      await IndexedDBService.saveProject(targetProject);

      // Update the current project if it's the one we modified
      if (currentProject()?.id === targetProject.id) {
        setCurrentProject({ ...targetProject });
      }

      // Update projects list
      setProjects((prev) => prev.map((p) => (p.id === targetProject.id ? targetProject : p)));

      console.log(`Successfully regenerated heatmap for "${targetProject.name}"`);
    } catch (error) {
      console.error("Failed to regenerate heatmap:", error);
    }
  },

  // Utility functions
  getStorageInfo: async () => {
    const info = await IndexedDBService.getStorageInfo();

    // Issue a warning if storage is getting full (much higher threshold for IndexedDB)
    if (info.percentage > 95) {
      addError({
        type: "storage",
        message: `Storage ${info.percentage}% full`,
        details: `Using ${info.used} MB of estimated ${info.used + info.available} MB. Consider exporting and deleting old projects.`,
        timestamp: new Date(),
      });
    }

    return info;
  },

  clearAllData: async () => {
    try {
      await IndexedDBService.clearAllData();
      setProjects([]);
      setCurrentProject(undefined);
      setSelectedTracks([]);
      setErrors([]);
    } catch (error) {
      addError({
        type: "storage",
        message: "Failed to clear all data",
        details: error instanceof Error ? error.message : "Unknown error",
        timestamp: new Date(),
      });
      throw error;
    }
  },
};
