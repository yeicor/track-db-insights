import { createSignal, For } from "solid-js";
import { appStore } from "../stores/appStore";
import { GPXProcessor } from "../services/gpxProcessor";
import type { FileUploadResult } from "../types";

interface FileUploadProps {
  class?: string;
  onUploadComplete?: (results: FileUploadResult[]) => void;
}

export function FileUpload(props: FileUploadProps) {
  const [isDragOver, setIsDragOver] = createSignal(false);
  const [uploadResults, setUploadResults] = createSignal<FileUploadResult[]>([]);

  let fileInputRef!: HTMLInputElement;

  const handleFiles = async (files: FileList) => {
    const project = appStore.currentProject();
    if (!project) {
      appStore.addError({
        type: "general",
        message: "No project selected",
        details: "Please create or select a project before uploading files",
      });
      return;
    }

    const fileArray = Array.from(files);
    const gpxFiles = fileArray.filter((file) => file.name.toLowerCase().endsWith(".gpx") || file.type === "application/gpx+xml");

    if (gpxFiles.length === 0) {
      appStore.addError({
        type: "file-parse",
        message: "No GPX files found",
        details: "Please select valid GPX files",
      });
      return;
    }

    const results: FileUploadResult[] = [];
    const processedTracks: any[] = [];

    appStore.setLoading(true, `Processing ${gpxFiles.length} files...`, 0);

    for (let i = 0; i < gpxFiles.length; i++) {
      const file = gpxFiles[i];

      const progressCallback = (progress: number, message: string) => {
        const overallProgress = (i / gpxFiles.length) * 100 + progress / gpxFiles.length;
        appStore.setLoading(true, `File ${i + 1}/${gpxFiles.length}: ${message}`, overallProgress);
      };

      try {
        const { result, track } = await GPXProcessor.processGPXFile(file, progressCallback);
        results.push(result);

        if (result.success && track) {
          processedTracks.push(track);
        }
      } catch (error) {
        results.push({
          success: false,
          fileName: file.name,
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    // Add processed tracks to project
    if (processedTracks.length > 0) {
      try {
        appStore.addTracksToProject(project.id, processedTracks);
      } catch (error) {
        appStore.addError({
          type: "storage",
          message: "Failed to add tracks to project",
          details: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    appStore.setLoading(false);
    setUploadResults(results);
    props.onUploadComplete?.(results);

    // Show summary
    const successful = results.filter((r) => r.success).length;
    const failed = results.length - successful;

    if (successful > 0) {
      appStore.addError({
        type: "general",
        message: `Successfully processed ${successful} file${successful > 1 ? "s" : ""}`,
        details: failed > 0 ? `${failed} file${failed > 1 ? "s" : ""} failed to process` : undefined,
      });
    }

    if (failed > 0) {
      appStore.addError({
        type: "file-parse",
        message: `Failed to process ${failed} file${failed > 1 ? "s" : ""}`,
        details: results
          .filter((r) => !r.success)
          .map((r) => `${r.fileName}: ${r.error}`)
          .join(", "),
      });
    }
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    if (e.dataTransfer?.files) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleFileInput = (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (input.files) {
      handleFiles(input.files);
    }
  };

  const openFileDialog = () => {
    fileInputRef.click();
  };

  const clearResults = () => {
    setUploadResults([]);
  };

  return (
    <div class={`file-upload ${props.class || ""}`}>
      <div
        class={`upload-zone ${isDragOver() ? "drag-over" : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={openFileDialog}
        style={{
          border: "2px dashed var(--border-color)",
          "border-radius": "8px",
          padding: "40px 20px",
          "text-align": "center",
          cursor: "pointer",
          transition: "all 0.3s ease",
          "background-color": isDragOver() ? "var(--selected-bg)" : "var(--sidebar-bg)",
          "border-color": isDragOver() ? "var(--selected-border)" : "var(--border-color)",
        }}
      >
        <div class="upload-icon" style={{ "font-size": "48px", "margin-bottom": "16px", color: "var(--secondary-text)" }}>
          📁
        </div>
        <div class="upload-text">
          <h3 style={{ margin: "0 0 8px 0", color: "var(--text-color)" }}>Drop GPX files here or click to browse</h3>
          <p style={{ margin: "0", color: "var(--secondary-text)", "font-size": "14px" }}>Supports multiple .gpx files</p>
        </div>
      </div>

      <input ref={fileInputRef} type="file" accept=".gpx,application/gpx+xml" multiple style={{ display: "none" }} onChange={handleFileInput} />

      {uploadResults().length > 0 && (
        <div class="upload-results" style={{ "margin-top": "20px" }}>
          <div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", "margin-bottom": "12px" }}>
            <h4 style={{ margin: "0", color: "#333" }}>Upload Results</h4>
            <button
              onClick={clearResults}
              style={{
                background: "none",
                border: "1px solid #ccc",
                "border-radius": "4px",
                padding: "4px 8px",
                cursor: "pointer",
                "font-size": "12px",
              }}
            >
              Clear
            </button>
          </div>

          <div class="results-list" style={{ "max-height": "200px", "overflow-y": "auto" }}>
            <For each={uploadResults()}>
              {(result) => (
                <div
                  class="result-item"
                  style={{
                    display: "flex",
                    "align-items": "center",
                    padding: "8px 12px",
                    "margin-bottom": "4px",
                    "border-radius": "4px",
                    "background-color": result.success ? "#d4edda" : "#f8d7da",
                    border: `1px solid ${result.success ? "#c3e6cb" : "#f5c6cb"}`,
                  }}
                >
                  <div
                    class="result-icon"
                    style={{
                      "margin-right": "8px",
                      "font-size": "16px",
                    }}
                  >
                    {result.success ? "✅" : "❌"}
                  </div>
                  <div class="result-details" style={{ flex: 1, "min-width": 0 }}>
                    <div
                      class="result-filename"
                      style={{
                        "font-weight": "bold",
                        color: result.success ? "#155724" : "#721c24",
                        "font-size": "14px",
                        "white-space": "nowrap",
                        overflow: "hidden",
                        "text-overflow": "ellipsis",
                      }}
                    >
                      {result.fileName}
                    </div>
                    {result.error && (
                      <div
                        class="result-error"
                        style={{
                          "font-size": "12px",
                          color: "#721c24",
                          "margin-top": "2px",
                        }}
                      >
                        {result.error}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </For>
          </div>
        </div>
      )}
    </div>
  );
}
