import os
import logging
import pandas as pd
import geopandas as gpd
from shapely.geometry import Point
from flask import Flask, render_template, request, jsonify
from flask_sqlalchemy import SQLAlchemy
from datetime import datetime

# Configure logging
logging.basicConfig(level=logging.DEBUG)
logger = logging.getLogger(__name__)

# Initialize SQLAlchemy
db = SQLAlchemy()

def load_traffic_lights_to_db():
    """Load traffic light data from CSV into database."""
    from models import TrafficLight

    try:
        # Only load if no traffic lights exist in database
        if TrafficLight.query.first() is None:
            df = pd.read_csv('traffic_light_data/pedestrian_signals.csv')

            for _, row in df.iterrows():
                traffic_light = TrafficLight(
                    id=int(row['id']),  # Convert to native Python int
                    latitude=float(row['lat']),  # Convert to native Python float
                    longitude=float(row['lon'])  # Convert to native Python float
                )
                db.session.add(traffic_light)

            db.session.commit()
            logger.info("Successfully loaded traffic light data into database")
    except Exception as e:
        logger.error(f"Error loading traffic light data into database: {str(e)}")
        db.session.rollback()

def create_app():
    """Create and configure the Flask application."""
    app = Flask(__name__)

    # Configure the SQLAlchemy part of the app instance
    app.config['SQLALCHEMY_DATABASE_URI'] = os.environ.get('DATABASE_URL')
    app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
    app.secret_key = os.environ.get("SESSION_SECRET", "dev_key_only")

    # Initialize SQLAlchemy with the application
    db.init_app(app)

    with app.app_context():
        # Import models here to avoid circular imports
        from models import TrafficLight, JaywalkingIncident

        # Create database tables
        db.create_all()

        # Load initial traffic light data
        load_traffic_lights_to_db()

    @app.route('/')
    def index():
        """Render the main page."""
        return render_template('index.html')

    @app.route('/check_jaywalking', methods=['POST'])
    def check_jaywalking():
        """Check if user location indicates potential jaywalking."""
        try:
            data = request.get_json()
            user_lat = float(data.get('latitude'))
            user_lon = float(data.get('longitude'))

            # Create user location point
            user_point = Point(user_lon, user_lat)
            user_gdf = gpd.GeoDataFrame(geometry=[user_point], crs="EPSG:4326")

            # Get all traffic lights from database
            traffic_lights = TrafficLight.query.all()
            traffic_light_data = {
                'id': [t.id for t in traffic_lights],
                'lat': [t.latitude for t in traffic_lights],
                'lon': [t.longitude for t in traffic_lights]
            }

            # Create GeoDataFrame
            traffic_lights_gdf = gpd.GeoDataFrame(
                traffic_light_data,
                geometry=[Point(xy) for xy in zip(traffic_light_data['lon'], traffic_light_data['lat'])],
                crs="EPSG:4326"
            )

            # Calculate distances
            distances = traffic_lights_gdf.geometry.apply(
                lambda x: user_gdf.geometry[0].distance(x) * 111139  # Convert to meters
            )

            # Find nearest traffic light
            min_distance_idx = distances.idxmin()
            min_distance = distances[min_distance_idx]
            nearest_light_id = traffic_lights_gdf.iloc[min_distance_idx]['id']

            # Check if within buffer distance (20 meters)
            is_jaywalking = min_distance <= 20

            # If jaywalking detected, record the incident
            if is_jaywalking:
                incident = JaywalkingIncident(
                    latitude=user_lat,
                    longitude=user_lon,
                    traffic_light_id=int(nearest_light_id),  # Ensure integer type
                    distance=float(min_distance)  # Ensure float type
                )
                db.session.add(incident)
                db.session.commit()

            return jsonify({
                'is_jaywalking': bool(is_jaywalking),  # Explicitly convert to bool
                'nearest_traffic_light_id': int(nearest_light_id),
                'distance': float(min_distance)
            })

        except Exception as e:
            logger.error(f"Error processing request: {str(e)}")
            return jsonify({
                'error': 'Invalid input data'
            }), 400

    @app.route('/get_traffic_lights', methods=['GET'])
    def get_traffic_lights():
        """Return all traffic light locations."""
        try:
            # Get optional bounds parameters from request
            bounds = request.args.get('bounds')
            limit = min(int(request.args.get('limit', 1000)), 2000)
            
            # Query traffic lights
            query = TrafficLight.query
            
            # If bounds provided, filter by coordinates
            if bounds:
                try:
                    # Parse bounds format: "south,west,north,east"
                    south, west, north, east = map(float, bounds.split(','))
                    query = query.filter(
                        TrafficLight.latitude >= south,
                        TrafficLight.latitude <= north,
                        TrafficLight.longitude >= west,
                        TrafficLight.longitude <= east
                    )
                except Exception as bounds_error:
                    logger.error(f"Error parsing bounds: {str(bounds_error)}")
            
            # Limit and get results
            traffic_lights = query.limit(limit).all()
            
            # Ensure all values are native Python types to avoid serialization issues
            result = [{
                'id': int(light.id),
                'lat': float(light.latitude),
                'lon': float(light.longitude)
            } for light in traffic_lights if (
                # Filter out invalid coordinates
                light.latitude is not None and 
                light.longitude is not None and
                abs(light.latitude) <= 90 and
                abs(light.longitude) <= 180
            )]
            
            logger.info(f"Successfully retrieved {len(result)} traffic lights")
            return jsonify(result)
        except Exception as e:
            logger.error(f"Error fetching traffic lights: {str(e)}")
            return jsonify({'error': f'Failed to fetch traffic lights: {str(e)}'}), 500

    return app

# Create the application instance
app = create_app()

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True)