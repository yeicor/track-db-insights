import { createSignal, Show, For } from "solid-js";
import { appStore } from "../stores/appStore";
import type { Project } from "../types";
import { FileUpload } from "./FileUpload";
import { StorageManager } from "./StorageManager";

export function Sidebar() {
  const [showNewProjectDialog, setShowNewProjectDialog] = createSignal(false);
  const [newProjectName, setNewProjectName] = createSignal("");
  const [newProjectDescription, setNewProjectDescription] = createSignal("");

  const projects = appStore.projects;
  const currentProject = appStore.currentProject;
  const selectedTracks = appStore.selectedTracks;
  const activeTab = appStore.activeTab;
  const sidebarOpen = appStore.sidebarOpen;

  const createProject = () => {
    const name = newProjectName().trim();
    if (!name) return;

    try {
      appStore.createProject(name, newProjectDescription().trim() || undefined);
      setNewProjectName("");
      setNewProjectDescription("");
      setShowNewProjectDialog(false);
    } catch (error) {
      console.error("Failed to create project:", error);
    }
  };

  const deleteProject = (projectId: string, event: Event) => {
    event.stopPropagation();

    if (confirm("Are you sure you want to delete this project? This action cannot be undone.")) {
      try {
        appStore.deleteProject(projectId);
      } catch (error) {
        console.error("Failed to delete project:", error);
      }
    }
  };

  const exportProject = async (project: Project, event: Event) => {
    event.stopPropagation();

    try {
      const exportData = await appStore.exportProject(project);
      const blob = new Blob([JSON.stringify(exportData)], { type: "application/json" });
      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = `${project.name.replace(/[^a-z0-9]/gi, "_")}_export.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Failed to export project:", error);
    }
  };

  const importProject = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";

    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const jsonData = e.target?.result as string;
          appStore.importProject(jsonData);
        } catch (error) {
          console.error("Failed to import project:", error);
        }
      };
      reader.readAsText(file);
    };

    input.click();
  };

  const formatDistance = (meters: number): string => {
    if (meters < 1000) {
      return `${meters.toFixed(0)} m`;
    }
    return `${(meters / 1000).toFixed(2)} km`;
  };

  const formatDuration = (seconds?: number): string => {
    if (!seconds) return "N/A";

    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);

    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  };

  return (
    <div
      class="sidebar"
      style={{
        position: "fixed",
        left: "0",
        top: "0",
        bottom: "0",
        width: sidebarOpen() ? "400px" : "0",
        "background-color": "var(--sidebar-bg)",
        "border-right": "1px solid var(--border-color)",
        "z-index": 1000,
        transition: "width 0.3s ease",
        overflow: "hidden",
        "box-shadow": sidebarOpen() ? "2px 0 8px rgba(0,0,0,0.1)" : "none",
      }}
    >
      <div style={{ width: "400px", height: "100%", display: "flex", "flex-direction": "column" }}>
        {/* Header */}
        <div
          style={{
            padding: "20px",
            "border-bottom": "1px solid var(--border-color)",
            display: "flex",
            "justify-content": "space-between",
            "align-items": "center",
          }}
        >
          <h2 style={{ margin: "0", "font-size": "20px", "font-weight": "bold", color: "var(--text-color)" }}>Track DB Insights</h2>
          <button
            onClick={() => appStore.toggleSidebar()}
            style={{
              background: "none",
              border: "none",
              "font-size": "18px",
              cursor: "pointer",
              padding: "5px",
            }}
          >
            ✕
          </button>
        </div>

        {/* Tab Navigation */}
        <div
          class="tab-navigation"
          style={{
            display: "flex",
            "border-bottom": "1px solid var(--border-color)",
            "background-color": "var(--tab-bg)",
          }}
        >
          {(["projects", "tracks", "analysis", "settings"] as const).map((tab) => (
            <button
              class={`tab-button ${activeTab() === tab ? "active" : ""}`}
              onClick={() => appStore.setActiveTab(tab)}
              style={{
                flex: 1,
                padding: "12px 8px",
                border: "none",
                "background-color": activeTab() === tab ? "var(--tab-active-bg)" : "transparent",
                "border-bottom": activeTab() === tab ? "2px solid var(--tab-active-text)" : "2px solid transparent",
                cursor: "pointer",
                "font-size": "14px",
                "font-weight": activeTab() === tab ? "bold" : "normal",
                color: activeTab() === tab ? "var(--tab-active-text)" : "var(--tab-text)",
                "text-transform": "capitalize",
              }}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Content Area */}
        <div style={{ flex: 1, overflow: "auto" }}>
          <Show when={activeTab() === "projects"}>
            <div style={{ padding: "20px" }}>
              {/* Project Controls */}
              <div style={{ "margin-bottom": "20px" }}>
                <div style={{ display: "flex", gap: "8px", "margin-bottom": "12px" }}>
                  <button
                    onClick={() => setShowNewProjectDialog(true)}
                    style={{
                      flex: 1,
                      padding: "8px 16px",
                      "background-color": "var(--button-bg)",
                      color: "var(--button-text)",
                      border: "none",
                      "border-radius": "4px",
                      cursor: "pointer",
                      "font-size": "14px",
                    }}
                  >
                    New Project
                  </button>
                  <button
                    onClick={importProject}
                    style={{
                      flex: 1,
                      padding: "8px 16px",
                      "background-color": "var(--secondary-text)",
                      color: "var(--button-text)",
                      border: "none",
                      "border-radius": "4px",
                      cursor: "pointer",
                      "font-size": "14px",
                    }}
                  >
                    Import Project
                  </button>
                </div>
              </div>

              {/* Projects List */}
              <div>
                <h3 style={{ margin: "0 0 12px 0", "font-size": "16px", color: "#333" }}>Projects ({projects().length})</h3>

                <Show when={projects().length === 0}>
                  <div
                    style={{
                      padding: "20px",
                      "text-align": "center",
                      color: "#666",
                      "background-color": "#f8f9fa",
                      "border-radius": "4px",
                    }}
                  >
                    No projects yet. Create your first project to get started!
                  </div>
                </Show>

                <For each={projects()}>
                  {(project) => (
                    <div
                      class="project-item"
                      onClick={() => appStore.selectProject(project.id)}
                      style={{
                        padding: "12px",
                        "margin-bottom": "8px",
                        border: "1px solid var(--border-color)",
                        "border-radius": "4px",
                        cursor: "pointer",
                        "background-color": currentProject()?.id === project.id ? "var(--selected-bg)" : "var(--sidebar-bg)",
                        "border-color": currentProject()?.id === project.id ? "var(--selected-border)" : "var(--border-color)",
                        color: currentProject()?.id === project.id ? "var(--selected-text)" : "var(--text-color)",
                        transition: "all 0.2s ease",
                      }}
                    >
                      <div style={{ display: "flex", "justify-content": "space-between", "align-items": "flex-start" }}>
                        <div style={{ flex: 1, "min-width": 0 }}>
                          <h4
                            style={{
                              margin: "0 0 4px 0",
                              "font-size": "14px",
                              "font-weight": "bold",
                              "white-space": "nowrap",
                              overflow: "hidden",
                              "text-overflow": "ellipsis",
                            }}
                          >
                            {project.name}
                          </h4>
                          <div style={{ "font-size": "12px", color: "#666", "margin-bottom": "8px" }}>{project.description || "No description"}</div>
                          <div style={{ "font-size": "11px", color: "#888" }}>
                            <div>
                              {project.stats.totalTracks} tracks • {formatDistance(project.stats.totalDistance)}
                            </div>
                            <div>Modified: {project.lastModified.toLocaleDateString()}</div>
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: "4px", "margin-left": "8px" }}>
                          <button
                            onClick={(e) => exportProject(project, e)}
                            style={{
                              background: "none",
                              border: "1px solid #ccc",
                              "border-radius": "3px",
                              padding: "4px 6px",
                              cursor: "pointer",
                              "font-size": "12px",
                              color: "#666",
                            }}
                          >
                            Export
                          </button>
                          <button
                            onClick={(e) => deleteProject(project.id, e)}
                            style={{
                              background: "none",
                              border: "1px solid #dc3545",
                              "border-radius": "3px",
                              padding: "4px 6px",
                              cursor: "pointer",
                              "font-size": "12px",
                              color: "#dc3545",
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </For>
              </div>

              {/* New Project Dialog */}
              <Show when={showNewProjectDialog()}>
                <div
                  style={{
                    position: "fixed",
                    top: "0",
                    left: "0",
                    right: "0",
                    bottom: "0",
                    "background-color": "rgba(0,0,0,0.5)",
                    "z-index": 2000,
                    display: "flex",
                    "align-items": "center",
                    "justify-content": "center",
                  }}
                >
                  <div
                    style={{
                      "background-color": "var(--sidebar-bg)",
                      padding: "24px",
                      "border-radius": "8px",
                      width: "90%",
                      "max-width": "400px",
                      "box-shadow": "0 4px 12px rgba(0,0,0,0.3)",
                      color: "var(--text-color)",
                      border: "1px solid var(--border-color)",
                    }}
                  >
                    <h3 style={{ margin: "0 0 16px 0", "font-size": "18px" }}>Create New Project</h3>

                    <div style={{ "margin-bottom": "16px" }}>
                      <label style={{ display: "block", "margin-bottom": "4px", "font-size": "14px", "font-weight": "bold" }}>Project Name *</label>
                      <input
                        type="text"
                        placeholder="Enter project name"
                        value={newProjectName()}
                        onInput={(e) => setNewProjectName(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "8px 12px",
                          border: "1px solid #ccc",
                          "border-radius": "4px",
                          "font-size": "14px",
                        }}
                      />
                    </div>

                    <div style={{ "margin-bottom": "20px" }}>
                      <label style={{ display: "block", "margin-bottom": "4px", "font-size": "14px", "font-weight": "bold" }}>Description (optional)</label>
                      <textarea
                        placeholder="Enter project description"
                        value={newProjectDescription()}
                        onInput={(e) => setNewProjectDescription(e.target.value)}
                        style={{
                          width: "100%",
                          height: "80px",
                          padding: "8px 12px",
                          border: "1px solid #ccc",
                          "border-radius": "4px",
                          "font-size": "14px",
                          resize: "vertical",
                        }}
                      />
                    </div>

                    <div style={{ display: "flex", gap: "8px", "justify-content": "flex-end" }}>
                      <button
                        onClick={() => setShowNewProjectDialog(false)}
                        style={{
                          padding: "8px 16px",
                          border: "1px solid var(--border-color)",
                          "border-radius": "4px",
                          "background-color": "var(--input-bg)",
                          cursor: "pointer",
                          "font-size": "14px",
                          color: "var(--text-color)",
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={createProject}
                        disabled={!newProjectName().trim()}
                        style={{
                          padding: "8px 16px",
                          border: "none",
                          "border-radius": "4px",
                          "background-color": newProjectName().trim() ? "var(--button-bg)" : "#ccc",
                          color: "var(--button-text)",
                          cursor: newProjectName().trim() ? "pointer" : "not-allowed",
                          "font-size": "14px",
                        }}
                      >
                        Create
                      </button>
                    </div>
                  </div>
                </div>
              </Show>
            </div>
          </Show>

          <Show when={activeTab() === "tracks"}>
            <div style={{ padding: "20px" }}>
              <Show when={!currentProject()}>
                <div
                  style={{
                    padding: "20px",
                    "text-align": "center",
                    color: "#666",
                    "background-color": "#f8f9fa",
                    "border-radius": "4px",
                  }}
                >
                  Select a project to view and manage tracks
                </div>
              </Show>

              <Show when={currentProject()}>
                <div>
                  {/* File Upload */}
                  <div style={{ "margin-bottom": "24px" }}>
                    <h3 style={{ margin: "0 0 12px 0", "font-size": "16px", color: "#333" }}>Upload GPX Files</h3>
                    <FileUpload />
                  </div>

                  {/* Tracks List */}
                  <div>
                    <h3 style={{ margin: "0 0 12px 0", "font-size": "16px", color: "#333" }}>Tracks ({currentProject()?.stats.totalTracks || 0})</h3>

                    <Show when={currentProject()?.tracks.length === 0}>
                      <div
                        style={{
                          padding: "20px",
                          "text-align": "center",
                          color: "#666",
                          "background-color": "#f8f9fa",
                          "border-radius": "4px",
                        }}
                      >
                        No tracks yet. Upload some GPX files to get started!
                      </div>
                    </Show>

                    <For each={currentProject()?.tracks || []}>
                      {(track) => (
                        <div
                          class="track-item"
                          style={{
                            padding: "12px",
                            "margin-bottom": "8px",
                            border: "1px solid var(--border-color)",
                            "border-radius": "4px",
                            "background-color": selectedTracks().includes(track.id) ? "var(--selected-bg)" : "var(--sidebar-bg)",
                            "border-color": selectedTracks().includes(track.id) ? "var(--selected-border)" : "var(--border-color)",
                            color: selectedTracks().includes(track.id) ? "var(--selected-text)" : "var(--text-color)",
                            transition: "all 0.2s ease",
                          }}
                        >
                          <div style={{ display: "flex", "align-items": "flex-start" }}>
                            <input
                              type="checkbox"
                              checked={selectedTracks().includes(track.id)}
                              style={{ margin: "2px 8px 0 0" }}
                              onChange={() => appStore.toggleTrackSelection(track.id)}
                            />
                            <div style={{ flex: 1, "min-width": 0, cursor: "pointer" }} onClick={() => appStore.toggleTrackSelection(track.id)}>
                              <h4
                                style={{
                                  margin: "0 0 4px 0",
                                  "font-size": "14px",
                                  "font-weight": "bold",
                                  "white-space": "nowrap",
                                  overflow: "hidden",
                                  "text-overflow": "ellipsis",
                                }}
                              >
                                {track.name}
                              </h4>
                              <div style={{ "font-size": "12px", color: "#666", "margin-bottom": "6px" }}>{track.originalFileName}</div>
                              <div style={{ "font-size": "11px", color: "#888" }}>
                                <div>
                                  {formatDistance(track.totalDistance)} • {track.totalElevationGain.toFixed(0)}m ↑
                                </div>
                                <div>
                                  {formatDuration(track.totalTime)} • {track.trackPoints.length} points
                                </div>
                                <div>Uploaded: {track.uploadDate.toLocaleDateString()}</div>
                              </div>
                            </div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                if (confirm(`Delete track "${track.name}"?`)) {
                                  appStore.deleteTrack(currentProject()!.id, track.id);
                                }
                              }}
                              style={{
                                padding: "4px 8px",
                                "background-color": "#dc3545",
                                color: "var(--button-text)",
                                border: "none",
                                "border-radius": "3px",
                                cursor: "pointer",
                                "font-size": "12px",
                                "margin-left": "8px",
                                "align-self": "flex-start",
                              }}
                              title="Delete track"
                            >
                              🗑️
                            </button>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </div>
          </Show>

          <Show when={activeTab() === "analysis"}>
            <div style={{ padding: "20px" }}>
              <Show when={!currentProject()}>
                <div
                  style={{
                    padding: "20px",
                    "text-align": "center",
                    color: "var(--secondary-text)",
                    "background-color": "var(--hover-bg)",
                    "border-radius": "4px",
                    border: "1px solid var(--border-color)",
                  }}
                >
                  Select a project to view analysis
                </div>
              </Show>

              <Show when={currentProject()}>
                <div>
                  <h3 style={{ margin: "0 0 16px 0", "font-size": "16px", color: "var(--text-color)" }}>Project Statistics</h3>

                  <div
                    style={{
                      display: "grid",
                      "grid-template-columns": "1fr 1fr",
                      gap: "12px",
                      "margin-bottom": "20px",
                    }}
                  >
                    <div
                      style={{
                        padding: "12px",
                        "background-color": "var(--hover-bg)",
                        "border-radius": "4px",
                        "text-align": "center",
                        border: "1px solid var(--border-color)",
                      }}
                    >
                      <div style={{ "font-size": "20px", "font-weight": "bold", color: "#007bff" }}>{currentProject()?.stats.totalTracks || 0}</div>
                      <div style={{ "font-size": "12px", color: "var(--secondary-text)" }}>Tracks</div>
                    </div>

                    <div
                      style={{
                        padding: "12px",
                        "background-color": "var(--hover-bg)",
                        "border-radius": "4px",
                        "text-align": "center",
                        border: "1px solid var(--border-color)",
                      }}
                    >
                      <div style={{ "font-size": "20px", "font-weight": "bold", color: "#28a745" }}>{formatDistance(currentProject()?.stats.totalDistance || 0)}</div>
                      <div style={{ "font-size": "12px", color: "var(--secondary-text)" }}>Total Distance</div>
                    </div>

                    <div
                      style={{
                        padding: "12px",
                        "background-color": "var(--hover-bg)",
                        "border-radius": "4px",
                        "text-align": "center",
                        border: "1px solid var(--border-color)",
                      }}
                    >
                      <div style={{ "font-size": "20px", "font-weight": "bold", color: "#ffc107" }}>{(currentProject()?.stats.totalElevationGain || 0).toFixed(0)}m</div>
                      <div style={{ "font-size": "12px", color: "var(--secondary-text)" }}>Elevation Gain</div>
                    </div>

                    <div
                      style={{
                        padding: "12px",
                        "background-color": "var(--hover-bg)",
                        "border-radius": "4px",
                        "text-align": "center",
                        border: "1px solid var(--border-color)",
                      }}
                    >
                      <div style={{ "font-size": "20px", "font-weight": "bold", color: "#dc3545" }}>{(currentProject()?.stats.totalPoints || 0).toLocaleString()}</div>
                      <div style={{ "font-size": "12px", color: "var(--secondary-text)" }}>Total Points</div>
                    </div>
                  </div>

                  <div style={{ "margin-bottom": "20px" }}>
                    <h4 style={{ margin: "0 0 8px 0", "font-size": "14px", color: "var(--text-color)" }}>Storage</h4>
                    <div style={{ "font-size": "12px", color: "var(--secondary-text)" }}>Using IndexedDB for unlimited storage</div>
                  </div>
                </div>
              </Show>
            </div>
          </Show>

          <Show when={activeTab() === "settings"}>
            <div style={{ padding: "20px" }}>
              <h3 style={{ margin: "0 0 16px 0", "font-size": "16px", color: "var(--text-color)" }}>Settings</h3>

              <div style={{ "margin-bottom": "20px" }}>
                <h4 style={{ margin: "0 0 8px 0", "font-size": "14px", color: "var(--text-color)" }}>Theme</h4>
                <select
                  value={appStore.appSettings().theme}
                  onChange={(e) => appStore.updateSettings({ theme: e.target.value as "light" | "dark" | "auto" })}
                  style={{
                    width: "100%",
                    padding: "8px",
                    border: "1px solid var(--border-color)",
                    "border-radius": "4px",
                    "font-size": "14px",
                    "background-color": "var(--input-bg)",
                    color: "var(--text-color)",
                  }}
                >
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                  <option value="auto">Auto</option>
                </select>
              </div>

              <div style={{ "margin-bottom": "20px" }}>
                <label style={{ display: "flex", "align-items": "center", gap: "8px" }}>
                  <input
                    type="checkbox"
                    checked={appStore.appSettings().autoSave}
                    onChange={(e) => appStore.updateSettings({ autoSave: e.target.checked })}
                    style={{ "accent-color": "var(--button-bg)" }}
                  />
                  <span style={{ "font-size": "14px", color: "var(--text-color)" }}>Auto-save projects</span>
                </label>
              </div>

              <div style={{ "margin-bottom": "20px" }}>
                <h4 style={{ margin: "0 0 8px 0", "font-size": "14px", color: "var(--text-color)" }}>Heatmap Display</h4>
                <label style={{ display: "flex", "align-items": "center", gap: "8px", "margin-bottom": "8px" }}>
                  <input
                    type="checkbox"
                    checked={appStore.appSettings().heatmapEnabled}
                    onChange={(e) => appStore.updateSettings({ heatmapEnabled: e.target.checked })}
                    style={{ "accent-color": "var(--button-bg)" }}
                  />
                  <span style={{ "font-size": "14px", color: "var(--text-color)" }}>Enable heatmap visualization</span>
                </label>
                <label style={{ display: "flex", "align-items": "center", gap: "8px" }}>
                  <input
                    type="checkbox"
                    checked={appStore.appSettings().heatmapPerformanceMode}
                    disabled={!appStore.appSettings().heatmapEnabled}
                    onChange={(e) => appStore.updateSettings({ heatmapPerformanceMode: e.target.checked })}
                    style={{ "accent-color": "var(--button-bg)" }}
                  />
                  <span style={{ "font-size": "14px", color: appStore.appSettings().heatmapEnabled ? "var(--text-color)" : "var(--secondary-text)" }}>
                    Performance mode (reduced quality)
                  </span>
                </label>
                <div style={{ "font-size": "12px", color: "var(--secondary-text)", "margin-top": "4px" }}>Disable heatmap if experiencing performance issues with many tracks</div>

                <Show when={appStore.appSettings().heatmapEnabled}>
                  <div style={{ "margin-top": "12px" }}>
                    <h5 style={{ margin: "0 0 4px 0", "font-size": "13px", color: "var(--text-color)" }}>Heatmap Width</h5>
                    <input
                      type="range"
                      min="10"
                      max="200"
                      step="10"
                      value={appStore.appSettings().heatmapWidth}
                      onInput={(e) => appStore.updateSettings({ heatmapWidth: parseInt(e.target.value) })}
                      style={{
                        width: "100%",
                        "accent-color": "var(--button-bg)",
                        "background-color": "var(--input-bg)",
                      }}
                    />
                    <div style={{ "font-size": "12px", color: "var(--secondary-text)", "text-align": "center" }}>{appStore.appSettings().heatmapWidth} meters</div>
                  </div>
                </Show>
              </div>

              <div style={{ "margin-bottom": "20px" }}>
                <h4 style={{ margin: "0 0 8px 0", "font-size": "14px", color: "var(--text-color)" }}>Cache Size Limit</h4>
                <input
                  type="range"
                  min="100"
                  max="1000"
                  step="50"
                  value={appStore.appSettings().maxTrackPoints}
                  onInput={(e) => appStore.updateSettings({ maxTrackPoints: parseInt(e.target.value) })}
                  style={{ "accent-color": "var(--button-bg)" }}
                />
                <div style={{ "font-size": "12px", color: "var(--secondary-text)", "text-align": "center" }}>{appStore.appSettings().maxTrackPoints} points</div>
              </div>

              <div style={{ "margin-bottom": "20px" }}>
                <h4 style={{ margin: "0 0 8px 0", "font-size": "14px", color: "var(--text-color)" }}>Storage Management</h4>
                <StorageManager />
              </div>

              <div style={{ "margin-top": "40px", "padding-top": "20px", "border-top": "1px solid #e0e0e0" }}>
                <button
                  onClick={() => {
                    if (confirm("Are you sure you want to clear all data? This action cannot be undone.")) {
                      appStore.clearAllData();
                    }
                  }}
                  style={{
                    width: "100%",
                    padding: "10px",
                    "background-color": "#dc3545",
                    color: "var(--button-text)",
                    border: "none",
                    "border-radius": "4px",
                    cursor: "pointer",
                    "font-size": "14px",
                  }}
                >
                  Clear All Data
                </button>
              </div>
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}
