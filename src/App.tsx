import { onMount, Show, createEffect } from "solid-js";
import { Map } from "./components/Map";
import { Sidebar } from "./components/Sidebar";

import { appStore } from "./stores/appStore";
import "./App.css";

function App() {
  const sidebarOpen = appStore.sidebarOpen;
  const isLoading = appStore.isLoading;
  const loadingMessage = appStore.loadingMessage;
  const loadingProgress = appStore.loadingProgress;
  const errors = appStore.errors;

  onMount(async () => {
    // Initialize the app store with IndexedDB
    try {
      await appStore.initialize();
    } catch (error) {
      console.error("Failed to initialize app:", error);
    }
  });

  // Apply theme changes
  createEffect(() => {
    const settings = appStore.appSettings();
    const theme = settings.theme;

    const applyTheme = (isDark: boolean) => {
      const root = document.documentElement;
      if (isDark) {
        root.classList.add("dark-theme");
        root.classList.remove("light-theme");
      } else {
        root.classList.add("light-theme");
        root.classList.remove("dark-theme");
      }
    };

    if (theme === "dark") {
      applyTheme(true);
    } else if (theme === "light") {
      applyTheme(false);
    } else if (theme === "auto") {
      // Auto-detect system preference
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      applyTheme(prefersDark);

      // Listen for system theme changes
      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      const handleChange = (e: MediaQueryListEvent) => applyTheme(e.matches);
      mediaQuery.addEventListener("change", handleChange);

      return () => mediaQuery.removeEventListener("change", handleChange);
    }
  });

  const dismissError = (error: any) => {
    appStore.removeError(error);
  };

  return (
    <div class="app">
      {/* Sidebar */}
      <Sidebar />

      {/* Main Content */}
      <div
        class="main-content"
        style={{
          "margin-left": sidebarOpen() ? "400px" : "0",
          transition: "margin-left 0.3s ease",
          height: "100vh",
          position: "relative",
        }}
      >
        {/* Toggle Sidebar Button */}
        <Show when={!sidebarOpen()}>
          <button
            class="toggle-sidebar-btn"
            onClick={() => appStore.toggleSidebar()}
            style={{
              position: "absolute",
              top: "20px",
              left: "20px",
              "z-index": 1000,
              padding: "10px 15px",
              "background-color": "#fff",
              border: "1px solid #ccc",
              "border-radius": "4px",
              cursor: "pointer",
              "box-shadow": "0 2px 4px rgba(0,0,0,0.1)",
              "font-size": "14px",
            }}
          >
            ☰ Open Sidebar
          </button>
        </Show>

        {/* Map */}
        <Map class="main-map" />
      </div>

      {/* Loading Overlay */}
      <Show when={isLoading()}>
        <div
          class="loading-overlay"
          style={{
            position: "fixed",
            top: "0",
            left: "0",
            right: "0",
            bottom: "0",
            "background-color": "rgba(0,0,0,0.7)",
            "z-index": 2000,
            display: "flex",
            "align-items": "center",
            "justify-content": "center",
          }}
        >
          <div
            style={{
              "background-color": "var(--sidebar-bg)",
              padding: "30px",
              "border-radius": "8px",
              "min-width": "300px",
              "max-width": "500px",
              "text-align": "center",
              "box-shadow": "0 4px 12px rgba(0,0,0,0.3)",
              border: "1px solid var(--border-color)",
              color: "var(--text-color)",
            }}
          >
            <div
              class="loading-spinner"
              style={{
                width: "40px",
                height: "40px",
                border: "4px solid #f3f3f3",
                "border-top": "4px solid #007bff",
                "border-radius": "50%",
                animation: "spin 1s linear infinite",
                margin: "0 auto 20px",
              }}
            />
            <div style={{ "font-size": "16px", "font-weight": "bold", "margin-bottom": "10px", color: "var(--text-color)" }}>{loadingMessage()}</div>
            <div
              class="progress-bar"
              style={{
                width: "100%",
                height: "8px",
                "background-color": "#f3f3f3",
                "border-radius": "4px",
                overflow: "hidden",
                "margin-bottom": "10px",
              }}
            >
              <div
                class="progress-fill"
                style={{
                  height: "100%",
                  background: "linear-gradient(90deg, #007bff, #0056b3)",
                  "border-radius": "4px",
                  transition: "width 0.3s ease",
                  width: `${loadingProgress()}%`,
                }}
              />
            </div>
            <div style={{ "font-size": "14px", color: "var(--secondary-text)" }}>{loadingProgress().toFixed(0)}% complete</div>
          </div>
        </div>
      </Show>

      {/* Error Messages */}
      <div
        class="error-container"
        style={{
          position: "fixed",
          top: "20px",
          right: "20px",
          "z-index": 1500,
          "max-width": "400px",
        }}
      >
        <Show when={errors().length > 0}>
          {errors().map((error) => (
            <div
              class="error-message"
              style={{
                "background-color": error.type === "general" && error.message.includes("Successfully") ? "#d4edda" : "#f8d7da",
                border: `1px solid ${error.type === "general" && error.message.includes("Successfully") ? "#c3e6cb" : "#f5c6cb"}`,
                color: error.type === "general" && error.message.includes("Successfully") ? "#155724" : "#721c24",
                padding: "12px 16px",
                "border-radius": "4px",
                "margin-bottom": "8px",
                "box-shadow": "0 2px 4px rgba(0,0,0,0.1)",
                position: "relative",
                animation: "slideIn 0.3s ease",
              }}
            >
              <button
                onClick={() => dismissError(error)}
                style={{
                  position: "absolute",
                  top: "8px",
                  right: "8px",
                  background: "none",
                  border: "none",
                  "font-size": "16px",
                  cursor: "pointer",
                  color: "inherit",
                  opacity: 0.7,
                }}
              >
                ✕
              </button>
              <div style={{ "font-size": "14px", "font-weight": "bold", "margin-bottom": "4px" }}>{error.message}</div>
              <Show when={error.details}>
                <div style={{ "font-size": "12px", opacity: 0.9 }}>{error.details}</div>
              </Show>
              <div style={{ "font-size": "11px", opacity: 0.7, "margin-top": "4px" }}>{error.timestamp.toLocaleTimeString()}</div>
            </div>
          ))}
        </Show>
      </div>

      {/* Custom Styles */}
      <style>
        {`
          @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }

          @keyframes slideIn {
            from {
              transform: translateX(100%);
              opacity: 0;
            }
            to {
              transform: translateX(0);
              opacity: 1;
            }
          }

          .app {
            height: 100vh;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen',
              'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue',
              sans-serif;
            -webkit-font-smoothing: antialiased;
            -moz-osx-font-smoothing: grayscale;
          }

          .main-map {
            width: 100%;
            height: 100%;
          }

          /* Light theme (default) */
          :root,
          .light-theme {
            --bg-color: #ffffff;
            --text-color: #333333;
            --border-color: #e0e0e0;
            --sidebar-bg: #ffffff;
            --hover-bg: #f8f9fa;
            --input-bg: #ffffff;
            --button-bg: #007bff;
            --button-text: #ffffff;
            --secondary-text: #666666;
            --tab-bg: #f8f9fa;
            --tab-active-bg: #ffffff;
            --tab-text: #666666;
            --tab-active-text: #007bff;
            --scrollbar-track: #f1f1f1;
            --scrollbar-thumb: #c1c1c1;
            --scrollbar-thumb-hover: #a8a8a8;
            --selected-bg: #e3f2fd;
            --selected-border: #2196f3;
            --selected-text: #333333;
          }

          /* Dark theme */
          .dark-theme {
            --bg-color: #0d1117;
            --text-color: #f0f6fc;
            --border-color: #30363d;
            --sidebar-bg: #161b22;
            --hover-bg: #21262d;
            --input-bg: #0d1117;
            --button-bg: #238636;
            --button-text: #ffffff;
            --secondary-text: #8b949e;
            --tab-bg: #21262d;
            --tab-active-bg: #161b22;
            --tab-text: #8b949e;
            --tab-active-text: #58a6ff;
            --scrollbar-track: #21262d;
            --scrollbar-thumb: #6e7681;
            --scrollbar-thumb-hover: #8b949e;
            --selected-bg: #1f2937;
            --selected-border: #58a6ff;
            --selected-text: #f0f6fc;
          }

          .toggle-sidebar-btn:hover {
            background-color: var(--hover-bg);
          }

          .project-item:hover,
          .track-item:hover {
            background-color: var(--hover-bg) !important;
          }

          .upload-zone:hover {
            background-color: var(--selected-bg) !important;
            border-color: var(--selected-border) !important;
          }

          /* Scrollbar styling */
          ::-webkit-scrollbar {
            width: 8px;
          }

          ::-webkit-scrollbar-track {
            background: var(--scrollbar-track);
          }

          ::-webkit-scrollbar-thumb {
            background: var(--scrollbar-thumb);
            border-radius: 4px;
          }

          ::-webkit-scrollbar-thumb:hover {
            background: var(--scrollbar-thumb-hover);
          }

          /* Apply theme colors to all elements */
          .app {
            background-color: var(--bg-color);
            color: var(--text-color);
          }

          .sidebar {
            background-color: var(--sidebar-bg) !important;
            color: var(--text-color) !important;
          }

          .main-content {
            background-color: var(--bg-color);
            color: var(--text-color);
          }

          /* Fix tab styling */
          .tab-navigation {
            background-color: var(--tab-bg) !important;
          }

          .tab-button {
            background-color: transparent !important;
            color: var(--tab-text) !important;
          }

          .tab-button.active {
            background-color: var(--tab-active-bg) !important;
            color: var(--tab-active-text) !important;
            border-bottom-color: var(--tab-active-text) !important;
          }

          /* Fix form inputs */
          input, select, textarea {
            background-color: var(--input-bg) !important;
            color: var(--text-color) !important;
            border-color: var(--border-color) !important;
          }

          /* Fix buttons */
          button {
            background-color: var(--button-bg) !important;
            color: var(--button-text) !important;
          }

          /* Fix text colors */
          h1, h2, h3, h4, h5, h6 {
            color: var(--text-color) !important;
          }

          .secondary-text {
            color: var(--secondary-text) !important;
          }

          /* Responsive design */
          @media (max-width: 768px) {
            .sidebar {
              width: 100% !important;
            }

            .main-content {
              margin-left: 0 !important;
            }
          }
        `}
      </style>
    </div>
  );
}

export default App;
