# Track DB Insights

A powerful client-side web application for analyzing GPS track data from GPX files. Built with modern web technologies to provide real-time track visualization, heatmap generation, and comprehensive analytics without requiring a server.

## ✨ Features

### 🗺️ Interactive Map Visualization
- **OpenStreetMap Integration**: High-quality map tiles with navigation controls
- **Real-time Rendering**: Smooth interaction even with thousands of track points
- **Multiple Layer Support**: Toggle between different map styles and overlays
- **Responsive Design**: Works seamlessly on desktop and mobile devices

### 📊 Advanced Analytics
- **Track Heatmaps**: Visualize frequently traveled paths
- **Statistical Analysis**: Distance, elevation gain, duration, and speed metrics
- **Track Comparison**: Compare multiple routes side-by-side
- **Performance Insights**: Detailed breakdowns of your track data

### ⚡ Performance Optimizations
- **Level of Detail (LOD)**: Automatic simplification based on zoom level for smooth performance
- **Spatial Indexing**: Fast spatial queries using KDBush for efficient data retrieval
- **Pre-computed Simplification**: Multiple detail levels calculated during import
- **Chunked Processing**: Large files processed incrementally with progress feedback

### 💾 Project Management
- **Local Storage**: All data stored locally in your browser
- **Project Organization**: Group related tracks into projects
- **Import/Export**: Share projects as JSON files
- **Auto-save**: Automatic saving of your work

### 📁 File Support
- **GPX Files**: Full support for GPX track files
- **Batch Upload**: Process multiple files simultaneously
- **Metadata Extraction**: Automatic extraction of track names, descriptions, and timestamps
- **Error Handling**: Robust error handling with detailed feedback

## 🚀 Getting Started

### Prerequisites
- Node.js (v16 or higher)
- npm or yarn

### Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd track-db-insights
```

2. Install dependencies:
```bash
npm install
```

3. Start the development server:
```bash
npm run dev
```

4. Open your browser and navigate to `http://localhost:5173`

### Building for Production

```bash
npm run build
```

The built files will be in the `dist` directory, ready for static hosting.

## 🏗️ Architecture

### Technology Stack
- **Frontend Framework**: SolidJS - Reactive UI library with excellent performance
- **Build Tool**: Vite - Fast build tool with hot module replacement
- **Mapping**: MapLibre GL JS - High-performance vector and raster maps
- **Spatial Operations**:
  - KDBush - Fast 2D spatial indexing
  - Simplify.js - High-quality line simplification
- **Data Processing**:
  - @mapbox/togeojson - GPX to GeoJSON conversion
- **Styling**: Custom CSS with modern features

### Key Components

#### Data Processing Pipeline
1. **File Upload**: Drag-and-drop or file picker interface
2. **GPX Parsing**: Convert GPX XML to structured data
3. **Preprocessing**: Generate multiple LOD levels and spatial indices
4. **Storage**: Persist processed data in browser's localStorage

#### Visualization Engine
1. **Map Rendering**: MapLibre GL JS for hardware-accelerated rendering
2. **Layer Management**: Dynamic layer creation and management
3. **LOD System**: Automatic detail level selection based on zoom
4. **Heatmap Generation**: Real-time heatmap calculation and rendering

#### State Management
- **Reactive Stores**: SolidJS signals for state management
- **Project State**: Current project, tracks, and UI state
- **Settings**: User preferences and application configuration

## 🎯 Usage

### Creating a Project
1. Click "New Project" in the sidebar
2. Enter a project name and optional description
3. Click "Create" to initialize your project

### Uploading GPX Files
1. Navigate to the "Tracks" tab
2. Drag and drop GPX files or click to browse
3. Watch the progress as files are processed
4. View your tracks on the map

### Analyzing Tracks
1. Switch to the "Analysis" tab to view statistics
2. Use track selection to focus on specific tracks
3. Explore the heatmap to identify popular paths
4. Export your project to share with others

### Project Management
- **Export**: Save your project as a JSON file
- **Import**: Load previously exported projects
- **Settings**: Customize themes, cache size, and other preferences

## 🔧 Configuration

### Map Styles
The application supports multiple map styles:
- OpenStreetMap (default)
- Satellite imagery (configurable)
- Custom style URLs

### Performance Settings
- **Cache Size**: Adjust localStorage usage limit
- **LOD Workers**: Configure preprocessing worker count
- **Hardware Acceleration**: Enable/disable GPU acceleration

### Data Processing
- **Simplification Tolerance**: Customize LOD generation
- **Spatial Index Size**: Optimize for your data size
- **Batch Size**: Control file processing chunks

## 📈 Performance Considerations

### Memory Usage
- Spatial indices are rebuilt on load to save storage space
- LOD levels are pre-computed to minimize runtime calculations
- Unused data is cleaned up automatically

### Storage Limits
- Browser localStorage typically allows 5-10MB per domain
- The app monitors usage and warns when approaching limits
- Consider exporting and clearing old projects regularly

### Optimization Tips
- Process files in smaller batches for better responsiveness
- Use appropriate LOD settings for your zoom levels
- Monitor storage usage in the Settings tab

## 🤝 Contributing

### Development Setup
1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

### Code Style
- TypeScript for type safety
- ESLint and Prettier for code formatting
- Conventional commits for commit messages

### Testing
- Unit tests for core utilities
- Integration tests for data processing
- Manual testing with various GPX files

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.

## 🙏 Acknowledgments

- [OpenStreetMap](https://www.openstreetmap.org/) for map data
- [MapLibre GL JS](https://maplibre.org/) for mapping technology
- [SolidJS](https://www.solidjs.com/) for the reactive framework
- [KDBush](https://github.com/mourner/kdbush) for spatial indexing
- [Simplify.js](https://mourner.github.io/simplify-js/) for line simplification

## 🐛 Known Issues

- Very large GPX files (>50MB) may cause memory issues
- Some older browsers may not support all features
- Safari may have localStorage limitations in private mode

## 🗺️ Roadmap

- [ ] Advanced track analysis (elevation profiles, speed analysis)
- [ ] Advanced visualization options (3D terrain, weather overlays)

## 📞 Support

If you encounter issues or have questions:
1. Check the browser console for error messages
2. Verify your GPX files are valid
3. Try clearing localStorage and restarting
4. Create an issue with detailed information

---

Built with ❤️ for the cycling and outdoor community.
