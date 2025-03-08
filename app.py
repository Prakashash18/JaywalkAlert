import os
import logging
import pandas as pd
import geopandas as gpd
from shapely.geometry import Point
from flask import Flask, render_template, request, jsonify

# Configure logging
logging.basicConfig(level=logging.DEBUG)
logger = logging.getLogger(__name__)

# Global variable to store the GeoDataFrame
traffic_lights_gdf = None

def load_traffic_lights():
    """Load traffic light data into a GeoDataFrame."""
    global traffic_lights_gdf
    try:
        # Read CSV file
        df = pd.read_csv('traffic_light_data/pedestrian_signals.csv')

        # Create geometry column from lat/lon
        geometry = [Point(xy) for xy in zip(df.lon, df.lat)]

        # Create GeoDataFrame with WGS84 CRS
        traffic_lights_gdf = gpd.GeoDataFrame(df, geometry=geometry, crs="EPSG:4326")
        logger.info("Successfully loaded traffic light data")

    except Exception as e:
        logger.error(f"Error loading traffic light data: {str(e)}")
        traffic_lights_gdf = None

def create_app():
    """Create and configure the Flask application."""
    app = Flask(__name__)
    app.secret_key = os.environ.get("SESSION_SECRET", "dev_key_only")

    # Load traffic light data
    load_traffic_lights()

    @app.route('/')
    def index():
        """Render the main page."""
        return render_template('index.html')

    @app.route('/check_jaywalking', methods=['POST'])
    def check_jaywalking():
        """
        Check if user location indicates potential jaywalking.
        Expects JSON with latitude and longitude.
        """
        if traffic_lights_gdf is None:
            return jsonify({
                'error': 'Traffic light data not available'
            }), 500

        try:
            data = request.get_json()
            user_lat = float(data.get('latitude'))
            user_lon = float(data.get('longitude'))

            # Create user location point
            user_point = Point(user_lon, user_lat)
            user_gdf = gpd.GeoDataFrame(geometry=[user_point], crs="EPSG:4326")

            # Calculate distances to all traffic lights
            # Convert to meters using geodesic distance
            distances = traffic_lights_gdf.geometry.apply(
                lambda x: user_gdf.geometry[0].distance(x) * 111139  # Approximate conversion to meters
            )

            # Find nearest traffic light
            min_distance_idx = distances.idxmin()
            min_distance = distances[min_distance_idx]
            nearest_light_id = traffic_lights_gdf.iloc[min_distance_idx]['id']

            # Check if within buffer distance (20 meters)
            is_jaywalking = min_distance <= 20

            return jsonify({
                'is_jaywalking': is_jaywalking,
                'nearest_traffic_light_id': int(nearest_light_id),
                'distance': float(min_distance)
            })

        except Exception as e:
            logger.error(f"Error processing request: {str(e)}")
            return jsonify({
                'error': 'Invalid input data'
            }), 400

    return app

# Create the application instance
app = create_app()

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)