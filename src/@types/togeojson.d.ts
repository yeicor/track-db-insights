declare module "@mapbox/togeojson" {
  export interface GeoJSONFeature {
    type: "Feature";
    geometry: {
      type: string;
      coordinates: number[][];
    };
    properties: {
      [key: string]: any;
      coordinateProperties?: {
        times?: string[];
        heartRates?: number[];
        cadences?: number[];
        powers?: number[];
        temperatures?: number[];
      };
    };
  }

  export interface GeoJSONFeatureCollection {
    type: "FeatureCollection";
    features: GeoJSONFeature[];
  }

  export function gpx(doc: Document): GeoJSONFeatureCollection;
  export function kml(doc: Document): GeoJSONFeatureCollection;
}
