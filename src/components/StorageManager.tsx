import { createSignal, For, Show, onMount } from "solid-js";
import { appStore } from "../stores/appStore";

export function StorageManager() {
  const [showManager, setShowManager] = createSignal(false);
  const [storageInfo, setStorageInfo] = createSignal({ used: 0, available: 1000, percentage: 0 });
  const projects = appStore.projects;

  onMount(async () => {
    try {
      const info = await appStore.getStorageInfo();
      setStorageInfo(info);
    } catch (error) {
      console.error("Failed to get storage info:", error);
    }
  });

  const getProjectSize = (project: any): number => {
    // Estimate project size in KB
    const projectJson = JSON.stringify(project);
    return Math.round((projectJson.length * 2) / 1024); // Rough estimate in KB
  };

  const getSizeBreakdown = () => {
    const allProjects = projects();
    return allProjects
      .map((project) => ({
        id: project.id,
        name: project.name,
        size: getProjectSize(project),
        trackCount: project.tracks.length,
        lastModified: project.lastModified,
      }))
      .sort((a, b) => b.size - a.size);
  };

  const deleteProject = (projectId: string) => {
    if (confirm("Are you sure you want to delete this project to free up storage space?")) {
      try {
        appStore.deleteProject(projectId);
        appStore.addError({
          type: "general",
          message: "Project deleted successfully",
          details: "Storage space has been freed up",
        });
      } catch (error) {
        appStore.addError({
          type: "storage",
          message: "Failed to delete project",
          details: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }
  };

  const exportAndDelete = async (project: any) => {
    try {
      // Export first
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

      // Then delete
      if (confirm("Project exported! Delete the original to free up storage space?")) {
        appStore.deleteProject(project.id);
        appStore.addError({
          type: "general",
          message: "Project exported and deleted",
          details: "Storage space has been freed up",
        });
      }
    } catch (error) {
      appStore.addError({
        type: "storage",
        message: "Failed to export project",
        details: error instanceof Error ? error.message : "Unknown error",
      });
    }
  };

  const clearAllData = () => {
    if (confirm("Are you sure you want to clear ALL data? This cannot be undone!")) {
      if (confirm("Last chance! This will delete all projects permanently.")) {
        appStore.clearAllData();
        setShowManager(false);
      }
    }
  };

  const sizeBreakdown = getSizeBreakdown();

  return (
    <>
      <button
        onClick={() => setShowManager(true)}
        style={{
          padding: "8px 12px",
          border: "1px solid var(--border-color)",
          "border-radius": "4px",
          "background-color": storageInfo().percentage > 80 ? "#dc3545" : "#17a2b8",
          color: "var(--button-text)",
          cursor: "pointer",
          "font-size": "12px",
          margin: "8px 0",
        }}
      >
        Manage Storage ({storageInfo().percentage}% used)
      </button>

      <Show when={showManager()}>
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
          onClick={() => setShowManager(false)}
        >
          <div
            style={{
              "background-color": "var(--sidebar-bg)",
              padding: "24px",
              "border-radius": "8px",
              width: "90%",
              "max-width": "600px",
              "max-height": "80vh",
              overflow: "auto",
              "box-shadow": "0 4px 12px rgba(0,0,0,0.3)",
              border: "1px solid var(--border-color)",
              color: "var(--text-color)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", "margin-bottom": "20px" }}>
              <h2 style={{ margin: "0", "font-size": "20px", color: "#333" }}>Storage Management</h2>
              <button
                onClick={() => setShowManager(false)}
                style={{
                  background: "none",
                  border: "none",
                  "font-size": "20px",
                  cursor: "pointer",
                  padding: "5px",
                }}
              >
                ✕
              </button>
            </div>

            {/* Storage Usage Overview */}
            <div style={{ "margin-bottom": "24px" }}>
              <h3 style={{ margin: "0 0 12px 0", "font-size": "16px", color: "var(--text-color)" }}>Storage Usage</h3>
              <div
                style={{
                  width: "100%",
                  height: "12px",
                  "background-color": "var(--input-bg)",
                  "border-radius": "6px",
                  overflow: "hidden",
                  "margin-bottom": "8px",
                  border: "1px solid var(--border-color)",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    "background-color": storageInfo().percentage > 90 ? "#dc3545" : storageInfo().percentage > 70 ? "#ffc107" : "#28a745",
                    width: `${storageInfo().percentage}%`,
                    transition: "width 0.3s ease",
                  }}
                />
              </div>
              <div style={{ display: "flex", "justify-content": "space-between", "font-size": "14px", color: "var(--secondary-text)" }}>
                <span>{storageInfo().used.toFixed(2)} MB used</span>
                <span>
                  {storageInfo().percentage}% of ~{(storageInfo().used + storageInfo().available).toFixed(0)} MB
                </span>
              </div>
            </div>

            {/* Project List */}
            <div style={{ "margin-bottom": "24px" }}>
              <h3 style={{ margin: "0 0 12px 0", "font-size": "16px", color: "var(--text-color)" }}>Projects by Size</h3>
              <Show when={sizeBreakdown.length === 0}>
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
                  No projects found
                </div>
              </Show>

              <div style={{ "max-height": "300px", "overflow-y": "auto" }}>
                <For each={sizeBreakdown}>
                  {(project) => (
                    <div
                      style={{
                        display: "flex",
                        "justify-content": "space-between",
                        "align-items": "center",
                        padding: "12px",
                        "margin-bottom": "8px",
                        border: "1px solid var(--border-color)",
                        "border-radius": "4px",
                        "background-color": "var(--hover-bg)",
                      }}
                    >
                      <div style={{ flex: 1, "min-width": 0 }}>
                        <div
                          style={{
                            "font-weight": "bold",
                            "font-size": "14px",
                            "white-space": "nowrap",
                            overflow: "hidden",
                            "text-overflow": "ellipsis",
                            "margin-bottom": "4px",
                            color: "var(--text-color)",
                          }}
                        >
                          {project.name}
                        </div>
                        <div style={{ "font-size": "12px", color: "#666" }}>
                          {project.size} KB • {project.trackCount} tracks • Modified: {project.lastModified.toLocaleDateString()}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: "8px", "margin-left": "12px" }}>
                        <button
                          onClick={() => exportAndDelete(projects().find((p) => p.id === project.id))}
                          style={{
                            padding: "4px 8px",
                            border: "1px solid #17a2b8",
                            "border-radius": "3px",
                            "background-color": "#17a2b8",
                            color: "var(--button-text)",
                            cursor: "pointer",
                            "font-size": "12px",
                          }}
                        >
                          Export & Delete
                        </button>
                        <button
                          onClick={() => deleteProject(project.id)}
                          style={{
                            padding: "4px 8px",
                            border: "1px solid #dc3545",
                            "border-radius": "3px",
                            "background-color": "#dc3545",
                            color: "var(--button-text)",
                            cursor: "pointer",
                            "font-size": "12px",
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </div>

            {/* Storage Tips */}
            <div style={{ "margin-bottom": "24px" }}>
              <h3 style={{ margin: "0 0 12px 0", "font-size": "16px", color: "var(--text-color)" }}>Storage Tips</h3>
              <div style={{ "font-size": "14px", color: "var(--secondary-text)", "line-height": "1.5" }}>
                <ul style={{ margin: "0", "padding-left": "20px" }}>
                  <li>Export old projects before deleting to keep them safe</li>
                  <li>Browser storage limit is typically 5-10 MB per site</li>
                  <li>Large GPX files with many points use more storage</li>
                  <li>Consider splitting very large tracks into smaller files</li>
                </ul>
              </div>
            </div>

            {/* Danger Zone */}
            <div style={{ "border-top": "1px solid #e0e0e0", "padding-top": "20px" }}>
              <h3 style={{ margin: "0 0 12px 0", "font-size": "16px", color: "#dc3545" }}>Danger Zone</h3>
              <button
                onClick={clearAllData}
                style={{
                  padding: "10px 16px",
                  border: "2px solid #dc3545",
                  "border-radius": "4px",
                  "background-color": "#dc3545",
                  color: "var(--button-text)",
                  cursor: "pointer",
                  "font-size": "14px",
                  "font-weight": "bold",
                }}
              >
                Clear All Data
              </button>
              <div style={{ "font-size": "12px", color: "#666", "margin-top": "8px" }}>This will permanently delete all projects and cannot be undone</div>
            </div>
          </div>
        </div>
      </Show>
    </>
  );
}
